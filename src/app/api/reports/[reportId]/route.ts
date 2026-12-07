import { z } from "zod";
import { AppError } from "@/lib/api/errors";
import { withApiHandler } from "@/lib/api/handler";
import { getUserGitHubToken, requireSession } from "@/lib/auth-session";
import { checkUserRepoAdminOrMaintainer } from "@/lib/github/permissions";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

const uuidParamSchema = z.object({ reportId: z.string().uuid() });

export const GET = withApiHandler<{ reportId: string }>(async (req, { params }) => {
  const session = await requireSession(req);
  const parsedParam = uuidParamSchema.safeParse(params);
  if (!parsedParam.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid report identifier", [
      { field: "reportId", message: "Must be a valid UUID" },
    ]);
  }
  const reportId = parsedParam.data.reportId;
  const supabase = getSupabaseServiceClient();

  const { data: report } = await supabase
    .from("pr_reports")
    .select(
      "id, canonical_pr_id, version, is_latest, supersedes_report_id, triggered_by_user_id, status, overall_risk, report_payload, partial_metadata, model_id, prompt_version, input_tokens, output_tokens, error_code, started_at, completed_at, created_at"
    )
    .eq("id", reportId)
    .maybeSingle();

  if (!report) {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  const { data: pr } = await supabase
    .from("canonical_prs")
    .select(
      "id, canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_by_github_login, merged_at, lifecycle_state, repo:github_repositories(id, owner, name, full_name)"
    )
    .eq("id", report.canonical_pr_id)
    .maybeSingle();

  if (!pr || pr.lifecycle_state === "purged") {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  const [{ data: activeSub }, { data: accessLink }] = await Promise.all([
    supabase
      .from("user_repo_subscriptions")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("canonical_repo_id", pr.canonical_repo_id)
      .eq("enabled", true)
      .eq("status", "active")
      .maybeSingle(),
    supabase
      .from("user_report_access")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("canonical_pr_id", pr.id)
      .maybeSingle(),
  ]);

  if (!activeSub && !accessLink) {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  // Viewing any version updates canonical-PR-level last_accessed_at (ADR-023)
  await supabase.from("user_report_access").upsert(
    {
      user_id: session.user.id,
      canonical_pr_id: pr.id,
      last_accessed_at: new Date().toISOString(),
    },
    { onConflict: "user_id,canonical_pr_id" }
  );

  const [{ data: versions }, { data: deliveries }] = await Promise.all([
    supabase
      .from("pr_reports")
      .select("id, version, is_latest, status, overall_risk, created_at")
      .eq("canonical_pr_id", pr.id)
      .order("version", { ascending: false }),
    supabase
      .from("report_deliveries")
      .select("id, recipient_user_id, status, attempt_count, last_error_code, sent_at, updated_at, recipient:user(id, name, email)")
      .eq("report_id", report.id),
  ]);

  const repo = Array.isArray(pr.repo) ? pr.repo[0] : pr.repo;
  let canRerun = false;
  if (repo?.owner && repo?.name) {
    try {
      const ghToken = await getUserGitHubToken(session.user.id);
      canRerun = await checkUserRepoAdminOrMaintainer(ghToken, repo.owner, repo.name);
    } catch {
      canRerun = false;
    }
  }

  return {
    message: "Report retrieved",
    data: {
      report,
      pr: {
        ...pr,
        repo: repo ?? null,
      },
      versions: versions ?? [],
      deliveries: (deliveries ?? []).map((d) => {
        const rec = Array.isArray(d.recipient) ? d.recipient[0] : d.recipient;
        return {
          id: d.id,
          recipient_user_id: d.recipient_user_id,
          recipient_name: rec?.name ?? "MergeGuard User",
          recipient_email: rec?.email ?? null,
          status: d.status,
          attempt_count: d.attempt_count,
          last_error_code: d.last_error_code,
          sent_at: d.sent_at,
          updated_at: d.updated_at,
        };
      }),
      can_rerun: canRerun,
    },
  };
});
