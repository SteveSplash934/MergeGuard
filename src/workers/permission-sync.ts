import { writeAuditLog } from "@/lib/audit";
import { decryptToken } from "@/lib/crypto";
import { getResendClient } from "@/lib/email/resend";
import { getServerEnv } from "@/lib/env";
import { checkUserRepoAdminOrMaintainer } from "@/lib/github/permissions";
import { removeRepoWebhookIfOrphaned } from "@/lib/github/webhooks-manager";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

/**
 * Scheduled GitHub permission sync Lambda (ADR-008).
 * Verifies active subscribers still hold GitHub admin/maintainer permission,
 * deactivates lost-access subscriptions, cleans orphaned webhooks, preserves historical
 * user_report_access read-only, logs audit events, and notifies affected users.
 */
export async function runPermissionSync(): Promise<{ checked: number; deactivated: number }> {
  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();
  const nowIso = new Date().toISOString();

  const { data: activeSubs } = await supabase
    .from("user_repo_subscriptions")
    .select(
      "id, user_id, canonical_repo_id, repo:github_repositories(id, owner, name, full_name, is_active)"
    )
    .eq("enabled", true)
    .eq("status", "active");

  let checked = 0;
  let deactivated = 0;

  for (const sub of activeSubs ?? []) {
    checked += 1;
    const repo = Array.isArray(sub.repo) ? sub.repo[0] : sub.repo;
    if (!repo) continue;

    const { data: account } = await supabase
      .from("account")
      .select("accessToken")
      .eq("userId", sub.user_id)
      .eq("providerId", "github")
      .maybeSingle();

    let hasAccess = false;
    if (account?.accessToken && repo.is_active) {
      const rawToken = account.accessToken as string;
      const ghToken = rawToken.startsWith("v1:") ? decryptToken(rawToken) : rawToken;
      try {
        hasAccess = await checkUserRepoAdminOrMaintainer(ghToken, repo.owner, repo.name);
      } catch {
        continue; // Transient upstream failure: retry on next scheduled run
      }
    }

    if (!hasAccess) {
      await supabase
        .from("user_repo_subscriptions")
        .update({ enabled: false, status: "permission_lost", updated_at: nowIso })
        .eq("id", sub.id);

      const { count } = await supabase
        .from("user_repo_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("canonical_repo_id", sub.canonical_repo_id)
        .eq("enabled", true)
        .eq("status", "active");

      await supabase
        .from("github_repositories")
        .update({ active_subscriber_count: count ?? 0, updated_at: nowIso })
        .eq("id", sub.canonical_repo_id);

      await removeRepoWebhookIfOrphaned(supabase, sub.canonical_repo_id);

      await writeAuditLog(supabase, {
        actorUserId: sub.user_id,
        canonicalRepoId: sub.canonical_repo_id,
        action: "subscription.permission_lost",
        resourceType: "subscription",
        resourceId: sub.id,
        metadata: { source: "scheduled_sync" },
      });

      const { data: userRow } = await supabase
        .from("user")
        .select("email")
        .eq("id", sub.user_id)
        .maybeSingle();

      if (userRow?.email && env.RESEND_API_KEY) {
        try {
          await getResendClient().emails.send({
            from: env.RESEND_FROM_EMAIL,
            to: userRow.email as string,
            subject: `[MergeGuard] Monitoring paused for ${repo.full_name}`,
            text: `Your admin/maintainer access to ${repo.full_name} is no longer active. Monitoring has been paused while your historical reports remain read-only.`,
          });
        } catch {
          // Best-effort user notice
        }
      }

      deactivated += 1;
    }
  }

  logEvent("info", {
    event: "worker.permission_sync.completed",
    diagnostic: `checked=${checked},deactivated=${deactivated}`,
  });

  return { checked, deactivated };
}

export async function handler(): Promise<{ ok: true }> {
  try {
    await runPermissionSync();
    return { ok: true };
  } catch (err) {
    await emitMetric("WorkerError", 1, "Count", { Worker: "permission-sync" });
    logEvent("error", {
      event: "worker.permission_sync.failed",
      diagnostic: err instanceof Error ? err.name : "PermissionSyncError",
    });
    throw err;
  }
}
