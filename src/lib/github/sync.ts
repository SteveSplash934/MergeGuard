import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAuditLog } from "@/lib/audit";
import {
  listUserInstallationRepos,
  verifyUserInstallations,
} from "@/lib/github/permissions";
import { removeRepoWebhookIfOrphaned } from "@/lib/github/webhooks-manager";

export interface SyncResult {
  installation_count: number;
  repository_count: number;
  deactivated_subscriptions: number;
  synced_at: string;
}

/**
 * Synchronize caller's verified GitHub installations and admin/maintainer repositories (ADR-001, ADR-008).
 */
export async function syncUserGitHubInstallationsAndRepos(
  supabase: SupabaseClient,
  userId: string,
  userOAuthToken: string,
  installationHintId?: number
): Promise<SyncResult> {
  const nowIso = new Date().toISOString();
  const installations = await verifyUserInstallations(userOAuthToken);

  const verifiedIds: string[] = [];
  const accessibleRepoIds = new Set<string>();

  const targetInstallations = installationHintId
    ? installations.filter((inst) => inst.id === installationHintId)
    : installations;

  for (const inst of installations) {
    const { data: instRow, error: instErr } = await supabase
      .from("github_installations")
      .upsert(
        {
          github_installation_id: inst.id,
          account_login: inst.account.login,
          account_type: inst.account.type,
          is_active: true,
          updated_at: nowIso,
        },
        { onConflict: "github_installation_id" }
      )
      .select("id")
      .single();

    if (instErr || !instRow) continue;
    verifiedIds.push(instRow.id);

    await supabase.from("user_github_installations").upsert(
      {
        user_id: userId,
        installation_id: instRow.id,
        linked_at: nowIso,
      },
      { onConflict: "user_id,installation_id" }
    );

    if (targetInstallations.some((t) => t.id === inst.id)) {
      const repos = await listUserInstallationRepos(userOAuthToken, inst.id);
      for (const r of repos) {
        const { data: repoRow } = await supabase
          .from("github_repositories")
          .upsert(
            {
              github_repo_id: r.id,
              installation_id: instRow.id,
              owner: r.owner.login,
              name: r.name,
              full_name: r.full_name,
              visibility: r.private ? "private" : "public",
              default_branch: r.default_branch || "main",
              last_synced_at: nowIso,
              is_active: true,
              updated_at: nowIso,
            },
            { onConflict: "github_repo_id" }
          )
          .select("id")
          .single();
        if (repoRow) accessibleRepoIds.add(repoRow.id);
      }
    }
  }

  // Remove stale installation links no longer owned by user
  if (verifiedIds.length > 0) {
    await supabase
      .from("user_github_installations")
      .delete()
      .eq("user_id", userId)
      .not("installation_id", "in", `(${verifiedIds.join(",")})`);
  } else {
    await supabase.from("user_github_installations").delete().eq("user_id", userId);
  }

  // Deactivate subscriptions where caller lost admin/maintainer access (only when full sync ran)
  let deactivatedSubscriptions = 0;
  if (!installationHintId) {
    const { data: activeSubs } = await supabase
      .from("user_repo_subscriptions")
      .select("id, canonical_repo_id")
      .eq("user_id", userId)
      .eq("enabled", true)
      .eq("status", "active");

    for (const sub of activeSubs ?? []) {
      if (!accessibleRepoIds.has(sub.canonical_repo_id)) {
        await supabase
          .from("user_repo_subscriptions")
          .update({
            enabled: false,
            status: "permission_lost",
            updated_at: nowIso,
          })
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
          actorUserId: userId,
          canonicalRepoId: sub.canonical_repo_id,
          action: "subscription.permission_lost",
          resourceType: "repository",
          resourceId: sub.canonical_repo_id,
          metadata: { source: "sync" },
        });
        deactivatedSubscriptions += 1;
      }
    }
  }

  await writeAuditLog(supabase, {
    actorUserId: userId,
    action: "installations.synced",
    resourceType: "installation",
    metadata: {
      installation_count: installations.length,
      repository_count: accessibleRepoIds.size,
      deactivated_subscriptions: deactivatedSubscriptions,
    },
  });

  return {
    installation_count: installations.length,
    repository_count: accessibleRepoIds.size,
    deactivated_subscriptions: deactivatedSubscriptions,
    synced_at: nowIso,
  };
}
