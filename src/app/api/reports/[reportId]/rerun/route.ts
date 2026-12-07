import { z } from "zod";
import { AppError } from "@/lib/api/errors";
import { parseJsonBody, withApiHandler } from "@/lib/api/handler";
import { writeAuditLog } from "@/lib/audit";
import { getUserGitHubToken, requireSession } from "@/lib/auth-session";
import { enqueueAnalysisJob } from "@/lib/aws/sqs";
import { getServerEnv } from "@/lib/env";
import { checkUserRepoAdminOrMaintainer } from "@/lib/github/permissions";
import { rerunReportSchema } from "@/lib/schemas/reports";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

const uuidParamSchema = z.object({ reportId: z.string().uuid() });

export const POST = withApiHandler<{ reportId: string }>(async (req, { params }) => {
  const session = await requireSession(req);
  const parsedParam = uuidParamSchema.safeParse(params);
  if (!parsedParam.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid report identifier", [
      { field: "reportId", message: "Must be a valid UUID" },
    ]);
  }
  await parseJsonBody(req, rerunReportSchema);

  const reportId = parsedParam.data.reportId;
  const env = getServerEnv();
  const supabase = getSupabaseServiceClient();

  const { data: targetReport } = await supabase
    .from("pr_reports")
    .select("id, canonical_pr_id")
    .eq("id", reportId)
    .maybeSingle();

  if (!targetReport) {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  const { data: pr } = await supabase
    .from("canonical_prs")
    .select(
      "id, canonical_repo_id, pr_number, lifecycle_state, repo:github_repositories(id, owner, name, installation:github_installations(github_installation_id, is_active))"
    )
    .eq("id", targetReport.canonical_pr_id)
    .maybeSingle();

  if (!pr || pr.lifecycle_state === "purged") {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  const repo = Array.isArray(pr.repo) ? pr.repo[0] : pr.repo;
  const inst = repo
    ? Array.isArray(repo.installation)
      ? repo.installation[0]
      : repo.installation
    : null;

  if (!repo || !inst?.is_active) {
    throw new AppError("SUBSCRIPTION_INACTIVE", "Repository installation is inactive");
  }

  // ADR-016: Live GitHub admin/maintainer permission check
  const ghToken = await getUserGitHubToken(session.user.id);
  const isAdmin = await checkUserRepoAdminOrMaintainer(ghToken, repo.owner, repo.name);
  if (!isAdmin) {
    throw new AppError(
      "GITHUB_PERMISSION_REQUIRED",
      "Current GitHub admin or maintainer permission is required to rerun analysis"
    );
  }

  // Check all versions on this canonical PR
  const { data: allVersions } = await supabase
    .from("pr_reports")
    .select("id, version, status, created_at, triggered_by_user_id")
    .eq("canonical_pr_id", pr.id)
    .order("version", { ascending: false });

  const versions = allVersions ?? [];
  const latestVersionRow = versions[0];
  if (!latestVersionRow) {
    throw new AppError("REPORT_NOT_FOUND", "Report not found");
  }

  // Block rerun while queued, analyzing, or delayed (ADR-016)
  if (versions.some((v) => ["queued", "analyzing", "delayed"].includes(v.status))) {
    throw new AppError(
      "RERUN_IN_PROGRESS",
      "An analysis for this pull request is already in progress"
    );
  }

  // Enforce MAX_RERUNS_PER_PR (version 1 is initial run; reruns are version > 1)
  const existingRerunsCount = versions.filter((v) => v.version > 1).length;
  if (existingRerunsCount >= env.MAX_RERUNS_PER_PR) {
    throw new AppError(
      "RERUN_LIMIT_EXCEEDED",
      `Maximum of ${env.MAX_RERUNS_PER_PR} manual reruns per pull request exceeded`
    );
  }

  // Enforce RERUN_COOLDOWN_MINUTES from most recent report version
  const minutesSinceLast =
    (Date.now() - new Date(latestVersionRow.created_at).getTime()) / 60_000;
  if (minutesSinceLast < env.RERUN_COOLDOWN_MINUTES) {
    throw new AppError(
      "RERUN_COOLDOWN_ACTIVE",
      `Please wait ${env.RERUN_COOLDOWN_MINUTES} minutes between analysis runs`
    );
  }

  // Enforce MAX_RERUNS_PER_USER_DAY rolling 24h quota
  const twentyFourHoursAgo = new Date(Date.now() - 86_400_000).toISOString();
  const { count: userDailyReruns } = await supabase
    .from("pr_reports")
    .select("id", { count: "exact", head: true })
    .eq("triggered_by_user_id", session.user.id)
    .gte("created_at", twentyFourHoursAgo);

  if ((userDailyReruns ?? 0) >= env.MAX_RERUNS_PER_USER_DAY) {
    throw new AppError(
      "RERUN_LIMIT_EXCEEDED",
      `Daily limit of ${env.MAX_RERUNS_PER_USER_DAY} reruns exceeded`
    );
  }

  const nextVersion = latestVersionRow.version + 1;
  const { data: newReport, error: insertErr } = await supabase
    .from("pr_reports")
    .insert({
      canonical_pr_id: pr.id,
      version: nextVersion,
      is_latest: false,
      supersedes_report_id: latestVersionRow.id,
      triggered_by_user_id: session.user.id,
      status: "queued",
    })
    .select("id, version, supersedes_report_id, status, created_at")
    .single();

  if (insertErr || !newReport) {
    throw new AppError("SERVICE_UNAVAILABLE", "Unable to queue report rerun");
  }

  try {
    await enqueueAnalysisJob({
      reportId: newReport.id,
      canonicalPrId: pr.id,
      canonicalRepoId: repo.id,
      githubInstallationId: inst.github_installation_id as number,
      owner: repo.owner,
      repo: repo.name,
      prNumber: pr.pr_number,
    });
  } catch {
    await supabase.from("pr_reports").delete().eq("id", newReport.id);
    throw new AppError("SERVICE_UNAVAILABLE", "Analysis queue temporarily unavailable");
  }

  await writeAuditLog(supabase, {
    actorUserId: session.user.id,
    canonicalRepoId: repo.id,
    action: "report.rerun_requested",
    resourceType: "report",
    resourceId: newReport.id,
    metadata: {
      canonical_pr_id: pr.id,
      version: nextVersion,
      supersedes_report_id: latestVersionRow.id,
    },
  });

  return {
    status: 202,
    message: "Report rerun queued",
    data: newReport,
  };
});
