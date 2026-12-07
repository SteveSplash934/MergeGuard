import { AppError } from "@/lib/api/errors";
import { parseJsonBody, withApiHandler } from "@/lib/api/handler";
import { requireFreshSession, requireSession } from "@/lib/auth-session";
import { hashUserIdForTombstone } from "@/lib/crypto";
import { getServerEnv } from "@/lib/env";
import { removeRepoWebhookIfOrphaned } from "@/lib/github/webhooks-manager";
import { deleteAccountSchema, updateAccountSchema } from "@/lib/schemas/account";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const GET = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const supabase = getSupabaseServiceClient();

  const [{ data: instLinks }, { count: activeSubsCount }] = await Promise.all([
    supabase
      .from("user_github_installations")
      .select("id, linked_at, installation:github_installations(id, github_installation_id, account_login, account_type, is_active)")
      .eq("user_id", session.user.id),
    supabase
      .from("user_repo_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", session.user.id)
      .eq("enabled", true)
      .eq("status", "active"),
  ]);

  return {
    message: "Account retrieved",
    data: {
      user: session.user,
      installations: (instLinks ?? []).map((link) => {
        const inst = Array.isArray(link.installation) ? link.installation[0] : link.installation;
        return {
          link_id: link.id,
          linked_at: link.linked_at,
          ...inst,
        };
      }),
      active_subscriptions: activeSubsCount ?? 0,
    },
  };
});

export const PATCH = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const body = await parseJsonBody(req, updateAccountSchema);
  const supabase = getSupabaseServiceClient();

  const { data: updated, error } = await supabase
    .from("user")
    .update({ name: body.name, updatedAt: new Date().toISOString() })
    .eq("id", session.user.id)
    .select("id, name, email, image")
    .single();

  if (error || !updated) {
    throw new AppError("SERVICE_UNAVAILABLE", "Unable to update account settings");
  }

  return {
    message: "Account updated",
    data: updated,
  };
});

export const DELETE = withApiHandler(async (req) => {
  // ADR-011: Require fresh Better Auth re-authentication + typed phrase
  const session = await requireFreshSession(req, 300);
  await parseJsonBody(req, deleteAccountSchema);

  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();
  const userId = session.user.id;
  const nowIso = new Date().toISOString();

  // 1. Identify repos where user has active subscriptions so we can decrement & remove orphaned webhooks
  const { data: userSubs } = await supabase
    .from("user_repo_subscriptions")
    .select("id, canonical_repo_id, enabled, status")
    .eq("user_id", userId);

  const affectedRepoIds = [
    ...new Set((userSubs ?? []).map((s) => s.canonical_repo_id as string)),
  ];

  // 2. Identify canonical PRs linked only to this user (unshared) to hard-delete while preserving shared PRs
  const { data: userAccessLinks } = await supabase
    .from("user_report_access")
    .select("canonical_pr_id")
    .eq("user_id", userId);

  await supabase.from("user_report_access").delete().eq("user_id", userId);

  for (const link of userAccessLinks ?? []) {
    const prId = link.canonical_pr_id as string;
    const { count: remainingAccess } = await supabase
      .from("user_report_access")
      .select("id", { count: "exact", head: true })
      .eq("canonical_pr_id", prId);

    const { data: prRow } = await supabase
      .from("canonical_prs")
      .select("canonical_repo_id")
      .eq("id", prId)
      .maybeSingle();

    const { count: otherActiveSubs } = prRow
      ? await supabase
          .from("user_repo_subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("canonical_repo_id", prRow.canonical_repo_id)
          .eq("enabled", true)
          .eq("status", "active")
          .neq("user_id", userId)
      : { count: 0 };

    if ((remainingAccess ?? 0) === 0 && (otherActiveSubs ?? 0) === 0) {
      await supabase.from("canonical_prs").delete().eq("id", prId);
    }
  }

  // 3. Remove subscriptions & recipient links (cascade) and clean orphaned webhooks
  await supabase.from("user_repo_subscriptions").delete().eq("user_id", userId);
  for (const repoId of affectedRepoIds) {
    const { count } = await supabase
      .from("user_repo_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("canonical_repo_id", repoId)
      .eq("enabled", true)
      .eq("status", "active");

    await supabase
      .from("github_repositories")
      .update({ active_subscriber_count: count ?? 0, updated_at: nowIso })
      .eq("id", repoId);

    await removeRepoWebhookIfOrphaned(supabase, repoId);
  }

  // 4. Write anonymized account-deletion compliance tombstone (ADR-025)
  const purgeAfter = new Date(
    Date.now() + env.AUDIT_LOG_RETENTION_DAYS * 86_400_000
  ).toISOString();
  await supabase.from("account_deletion_tombstones").insert({
    user_uuid_hash: hashUserIdForTombstone(userId),
    deleted_at: nowIso,
    purge_after: purgeAfter,
  });

  // 5. Hard-delete user profile, sessions, accounts, and recipient links via ON DELETE CASCADE
  const { error: deleteUserErr } = await supabase.from("user").delete().eq("id", userId);
  if (deleteUserErr) {
    throw new AppError("SERVICE_UNAVAILABLE", "Unable to delete account");
  }

  return {
    message: "Account permanently deleted",
  };
});
