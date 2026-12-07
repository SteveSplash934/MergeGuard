import { getServerEnv } from "@/lib/env";
import { logEvent } from "@/lib/logger";
import { emitMetric } from "@/lib/metrics";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

/**
 * EventBridge scheduled retention & audit cleanup Lambda (ADR-007, ADR-014, ADR-025, ADR-026).
 * - Transitions canonical_prs active -> archived after REPORT_ACTIVE_DAYS (30d)
 * - Purges canonical_prs only when MAX(user_report_access.last_accessed_at) exceeds
 *   REPORT_PURGE_INACTIVE_DAYS (90d) AND age exceeds active+archive (or 0 access links remain)
 * - Hard-deletes report_deliveries, pr_reports, user_report_access while retaining a
 *   scrubbed canonical_prs tombstone with lifecycle_state='purged'
 * - Purges audit_logs and account_deletion_tombstones older than AUDIT_LOG_RETENTION_DAYS (365d)
 */
export async function runRetentionCleanup(): Promise<{
  archivedCount: number;
  purgedPrCount: number;
  purgedAuditCount: number;
}> {
  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();
  const now = Date.now();

  const activeCutoffIso = new Date(now - env.REPORT_ACTIVE_DAYS * 86_400_000).toISOString();
  const archiveCutoffIso = new Date(
    now - (env.REPORT_ACTIVE_DAYS + env.REPORT_ARCHIVE_DAYS) * 86_400_000
  ).toISOString();
  const inactiveAccessCutoffMs = now - env.REPORT_PURGE_INACTIVE_DAYS * 86_400_000;
  const auditCutoffIso = new Date(
    now - env.AUDIT_LOG_RETENTION_DAYS * 86_400_000
  ).toISOString();

  // 1. Archive active PRs past active window
  const { data: archivedRows } = await supabase
    .from("canonical_prs")
    .update({ lifecycle_state: "archived" })
    .eq("lifecycle_state", "active")
    .lt("created_at", activeCutoffIso)
    .select("id");

  // 2. Evaluate archived PRs past total active+archive window for inactivity purge
  const { data: candidates } = await supabase
    .from("canonical_prs")
    .select("id")
    .eq("lifecycle_state", "archived")
    .lt("created_at", archiveCutoffIso);

  let purgedPrCount = 0;
  for (const pr of candidates ?? []) {
    const { data: links } = await supabase
      .from("user_report_access")
      .select("last_accessed_at")
      .eq("canonical_pr_id", pr.id);

    const maxAccessMs = (links ?? []).reduce((max, row) => {
      const t = new Date(row.last_accessed_at as string).getTime();
      return t > max ? t : max;
    }, 0);

    const shouldPurge = !links || links.length === 0 || maxAccessMs < inactiveAccessCutoffMs;
    if (!shouldPurge) continue;

    const { data: reports } = await supabase
      .from("pr_reports")
      .select("id")
      .eq("canonical_pr_id", pr.id);

    const reportIds = (reports ?? []).map((r) => r.id as string);
    if (reportIds.length > 0) {
      await supabase.from("report_deliveries").delete().in("report_id", reportIds);
      await supabase.from("pr_reports").delete().in("id", reportIds);
    }
    await supabase.from("user_report_access").delete().eq("canonical_pr_id", pr.id);

    // Retain scrubbed canonical_prs tombstone for webhook idempotency (ADR-026)
    await supabase
      .from("canonical_prs")
      .update({
        title: "[purged]",
        author_github_login: "[purged]",
        merged_by_github_login: null,
        lifecycle_state: "purged",
      })
      .eq("id", pr.id);

    purgedPrCount += 1;
  }

  // 3. Purge audit logs & deletion tombstones past AUDIT_LOG_RETENTION_DAYS (ADR-025)
  const { data: purgedAudits } = await supabase
    .from("audit_logs")
    .delete()
    .lt("created_at", auditCutoffIso)
    .select("id");

  await supabase
    .from("account_deletion_tombstones")
    .delete()
    .lt("purge_after", new Date(now).toISOString());

  const summary = {
    archivedCount: archivedRows?.length ?? 0,
    purgedPrCount,
    purgedAuditCount: purgedAudits?.length ?? 0,
  };

  logEvent("info", {
    event: "worker.retention_cleanup.completed",
    diagnostic: `archived=${summary.archivedCount},purged_prs=${summary.purgedPrCount},purged_audits=${summary.purgedAuditCount}`,
  });

  return summary;
}

export async function handler(): Promise<{ ok: true }> {
  try {
    await runRetentionCleanup();
    return { ok: true };
  } catch (err) {
    await emitMetric("WorkerError", 1, "Count", { Worker: "retention-cleanup" });
    logEvent("error", {
      event: "worker.retention_cleanup.failed",
      diagnostic: err instanceof Error ? err.name : "RetentionCleanupError",
    });
    throw err;
  }
}
