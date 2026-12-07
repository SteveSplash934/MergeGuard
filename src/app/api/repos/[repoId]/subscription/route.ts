import { z } from "zod";
import { AppError } from "@/lib/api/errors";
import { parseJsonBody, withApiHandler } from "@/lib/api/handler";
import { writeAuditLog } from "@/lib/audit";
import { getUserGitHubToken, requireSession } from "@/lib/auth-session";
import { checkUserRepoAdminOrMaintainer } from "@/lib/github/permissions";
import {
  ensureRepoWebhook,
  removeRepoWebhookIfOrphaned,
} from "@/lib/github/webhooks-manager";
import { updateSubscriptionSchema } from "@/lib/schemas/repos";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

const uuidParamSchema = z.object({ repoId: z.string().uuid() });

export const PATCH = withApiHandler<{ repoId: string }>(async (req, { params }) => {
  const session = await requireSession(req);
  const parsedParam = uuidParamSchema.safeParse(params);
  if (!parsedParam.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid repository identifier", [
      { field: "repoId", message: "Must be a valid UUID" },
    ]);
  }
  const repoId = parsedParam.data.repoId;
  const body = await parseJsonBody(req, updateSubscriptionSchema);
  const supabase = getSupabaseServiceClient();

  const { data: repo } = await supabase
    .from("github_repositories")
    .select("id, owner, name, installation_id, is_active")
    .eq("id", repoId)
    .maybeSingle();

  if (!repo || !repo.is_active) {
    throw new AppError("REPOSITORY_NOT_FOUND", "Repository not found");
  }

  // Ensure user has linked installation and live GitHub admin/maintainer permission
  const { data: instLink } = await supabase
    .from("user_github_installations")
    .select("id")
    .eq("user_id", session.user.id)
    .eq("installation_id", repo.installation_id)
    .maybeSingle();

  if (!instLink) {
    throw new AppError("FORBIDDEN", "Repository is not linked to your installations");
  }

  const ghToken = await getUserGitHubToken(session.user.id);
  const hasPermission = await checkUserRepoAdminOrMaintainer(ghToken, repo.owner, repo.name);
  if (!hasPermission) {
    throw new AppError(
      "GITHUB_PERMISSION_REQUIRED",
      "Admin or maintainer permission on GitHub is required"
    );
  }

  // ADR-015: Validate all recipient_user_ids belong to active registered MergeGuard users
  if (body.recipient_user_ids) {
    const uniqueIds = [...new Set(body.recipient_user_ids)];
    if (uniqueIds.length > 0) {
      const { data: validUsers } = await supabase
        .from("user")
        .select("id")
        .in("id", uniqueIds);
      if ((validUsers?.length ?? 0) !== uniqueIds.length) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Recipients must be active registered MergeGuard users",
          [{ field: "recipient_user_ids", message: "Contains unregistered or invalid user IDs" }]
        );
      }
    }
  }

  const { data: existingSub } = await supabase
    .from("user_repo_subscriptions")
    .select("id, enabled, status, email_enabled, min_risk_level")
    .eq("user_id", session.user.id)
    .eq("canonical_repo_id", repoId)
    .maybeSingle();

  const nextEnabled = body.enabled ?? existingSub?.enabled ?? false;
  const nextStatus = nextEnabled ? "active" : "inactive";
  const nextEmailEnabled = body.email_enabled ?? existingSub?.email_enabled ?? true;
  const nextMinRisk = body.min_risk_level ?? existingSub?.min_risk_level ?? "Medium";
  const nowIso = new Date().toISOString();

  const { data: subRow, error: subErr } = await supabase
    .from("user_repo_subscriptions")
    .upsert(
      {
        user_id: session.user.id,
        canonical_repo_id: repoId,
        enabled: nextEnabled,
        status: nextStatus,
        email_enabled: nextEmailEnabled,
        min_risk_level: nextMinRisk,
        updated_at: nowIso,
      },
      { onConflict: "user_id,canonical_repo_id" }
    )
    .select("id, enabled, status, email_enabled, min_risk_level")
    .single();

  if (subErr || !subRow) {
    throw new AppError("SERVICE_UNAVAILABLE", "Unable to update repository subscription");
  }

  // Update normalized subscription_recipients (defaults to caller's account email user_id)
  if (body.recipient_user_ids !== undefined) {
    await supabase.from("subscription_recipients").delete().eq("subscription_id", subRow.id);
    const uniqueIds = [...new Set(body.recipient_user_ids)];
    if (uniqueIds.length > 0) {
      await supabase.from("subscription_recipients").insert(
        uniqueIds.map((uid) => ({
          subscription_id: subRow.id,
          user_id: uid,
        }))
      );
    }
  } else if (!existingSub && nextEnabled) {
    await supabase.from("subscription_recipients").upsert(
      {
        subscription_id: subRow.id,
        user_id: session.user.id,
      },
      { onConflict: "subscription_id,user_id" }
    );
  }

  // Recalculate active_subscriber_count and manage shared repository webhook lifecycle
  const { count: activeCount } = await supabase
    .from("user_repo_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("canonical_repo_id", repoId)
    .eq("enabled", true)
    .eq("status", "active");

  const nextCount = activeCount ?? 0;
  await supabase
    .from("github_repositories")
    .update({ active_subscriber_count: nextCount, updated_at: nowIso })
    .eq("id", repoId);

  if (nextCount > 0) {
    await ensureRepoWebhook(supabase, repoId);
  } else {
    await removeRepoWebhookIfOrphaned(supabase, repoId);
  }

  await writeAuditLog(supabase, {
    actorUserId: session.user.id,
    canonicalRepoId: repoId,
    action: nextEnabled ? "subscription.updated" : "subscription.disabled",
    resourceType: "subscription",
    resourceId: subRow.id,
    metadata: {
      enabled: nextEnabled,
      email_enabled: nextEmailEnabled,
      min_risk_level: nextMinRisk,
    },
  });

  const { data: recipients } = await supabase
    .from("subscription_recipients")
    .select("user_id")
    .eq("subscription_id", subRow.id);

  return {
    message: "Repository subscription updated",
    data: {
      ...subRow,
      recipient_user_ids: (recipients ?? []).map((r) => r.user_id),
    },
  };
});
