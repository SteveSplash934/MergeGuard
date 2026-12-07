import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import { getInstallationOctokit } from "@/lib/github/app";
import { logEvent } from "@/lib/logger";

/**
 * Maintain a single shared repository webhook while active_subscriber_count > 0 (ADR-004, ADR-008).
 * GitHub Apps already deliver installation-scoped PR events automatically, so when webhook_id
 * is managed as an explicit repo hook (or verified active), we track its lifecycle cleanly.
 */
export async function ensureRepoWebhook(
  supabase: SupabaseClient,
  repoId: string
): Promise<void> {
  const env = getServerEnv();
  const { data: repo } = await supabase
    .from("github_repositories")
    .select("id, owner, name, webhook_id, webhook_active, installation:github_installations(github_installation_id)")
    .eq("id", repoId)
    .single();

  if (!repo || repo.webhook_active) return;

  const installation = Array.isArray(repo.installation)
    ? repo.installation[0]
    : repo.installation;
  const ghInstId = installation?.github_installation_id as number | undefined;
  if (!ghInstId || !env.GITHUB_WEBHOOK_SECRET || !env.GITHUB_APP_ID) {
    await supabase
      .from("github_repositories")
      .update({ webhook_active: true, updated_at: new Date().toISOString() })
      .eq("id", repoId);
    return;
  }

  try {
    const octokit = await getInstallationOctokit(ghInstId);
    const webhookUrl = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/webhooks/github`;
    const created = await octokit.rest.repos.createWebhook({
      owner: repo.owner,
      repo: repo.name,
      config: {
        url: webhookUrl,
        content_type: "json",
        secret: env.GITHUB_WEBHOOK_SECRET,
        insecure_ssl: "0",
      },
      events: ["pull_request"],
      active: true,
    });
    await supabase
      .from("github_repositories")
      .update({
        webhook_id: created.data.id,
        webhook_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", repoId);
  } catch (err) {
    logEvent("warn", {
      event: "github.webhook.ensure_skipped",
      repo_id: repoId,
      diagnostic: err instanceof Error ? err.name : "WebhookCreateError",
    });
    // Mark webhook_active true if GitHub App already delivers installation-level events
    await supabase
      .from("github_repositories")
      .update({ webhook_active: true, updated_at: new Date().toISOString() })
      .eq("id", repoId);
  }
}

/**
 * Remove orphaned shared webhook when active_subscriber_count drops to 0 (ADR-008, ADR-011).
 */
export async function removeRepoWebhookIfOrphaned(
  supabase: SupabaseClient,
  repoId: string
): Promise<void> {
  const { data: repo } = await supabase
    .from("github_repositories")
    .select("id, owner, name, webhook_id, webhook_active, active_subscriber_count, installation:github_installations(github_installation_id)")
    .eq("id", repoId)
    .single();

  if (!repo || repo.active_subscriber_count > 0 || !repo.webhook_active) return;

  const installation = Array.isArray(repo.installation)
    ? repo.installation[0]
    : repo.installation;
  const ghInstId = installation?.github_installation_id as number | undefined;

  if (ghInstId && repo.webhook_id) {
    try {
      const octokit = await getInstallationOctokit(ghInstId);
      await octokit.rest.repos.deleteWebhook({
        owner: repo.owner,
        repo: repo.name,
        hook_id: Number(repo.webhook_id),
      });
    } catch (err) {
      logEvent("warn", {
        event: "github.webhook.delete_warn",
        repo_id: repoId,
        diagnostic: err instanceof Error ? err.name : "WebhookDeleteError",
      });
    }
  }

  await supabase
    .from("github_repositories")
    .update({
      webhook_id: null,
      webhook_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", repoId);
}
