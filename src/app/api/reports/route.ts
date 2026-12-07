import { parseSearchParams, withApiHandler } from "@/lib/api/handler";
import { buildKeysetPage, decodeCursor } from "@/lib/api/pagination";
import { requireSession } from "@/lib/auth-session";
import { listReportsQuerySchema } from "@/lib/schemas/reports";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const GET = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const query = parseSearchParams(req, listReportsQuerySchema);
  const supabase = getSupabaseServiceClient();

  // Resolve accessible canonical PRs (active repo subscriptions OR existing user_report_access links)
  const [{ data: activeSubs }, { data: accessLinks }] = await Promise.all([
    supabase
      .from("user_repo_subscriptions")
      .select("canonical_repo_id")
      .eq("user_id", session.user.id)
      .eq("enabled", true)
      .eq("status", "active"),
    supabase
      .from("user_report_access")
      .select("canonical_pr_id")
      .eq("user_id", session.user.id),
  ]);

  const activeRepoIds = (activeSubs ?? []).map((s) => s.canonical_repo_id as string);
  const linkedPrIds = (accessLinks ?? []).map((a) => a.canonical_pr_id as string);

  if (activeRepoIds.length === 0 && linkedPrIds.length === 0) {
    return {
      message: "No accessible reports",
      data: { items: [], next_cursor: null },
    };
  }

  let prQuery = supabase
    .from("canonical_prs")
    .select("id, canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_at, lifecycle_state, repo:github_repositories(id, full_name, owner, name)")
    .neq("lifecycle_state", "purged");

  if (query.repo_id) {
    prQuery = prQuery.eq("canonical_repo_id", query.repo_id);
  }

  if (activeRepoIds.length > 0 && linkedPrIds.length > 0) {
    prQuery = prQuery.or(
      `canonical_repo_id.in.(${activeRepoIds.join(",")}),id.in.(${linkedPrIds.join(",")})`
    );
  } else if (activeRepoIds.length > 0) {
    prQuery = prQuery.in("canonical_repo_id", activeRepoIds);
  } else {
    prQuery = prQuery.in("id", linkedPrIds);
  }

  if (query.q) {
    const asNumber = Number(query.q);
    if (Number.isInteger(asNumber) && asNumber > 0) {
      prQuery = prQuery.or(`pr_number.eq.${asNumber},title.ilike.%${query.q}%`);
    } else {
      prQuery = prQuery.ilike("title", `%${query.q}%`);
    }
  }

  const { data: prs } = await prQuery;
  const prMap = new Map((prs ?? []).map((p) => [p.id as string, p]));
  const accessiblePrIds = [...prMap.keys()];

  if (accessiblePrIds.length === 0) {
    return {
      message: "No matching reports",
      data: { items: [], next_cursor: null },
    };
  }

  let reportQuery = supabase
    .from("pr_reports")
    .select("id, canonical_pr_id, version, is_latest, supersedes_report_id, status, overall_risk, partial_metadata, report_payload, error_code, started_at, completed_at, created_at")
    .in("canonical_pr_id", accessiblePrIds)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(query.limit + 1);

  if (query.latest_only) {
    reportQuery = reportQuery.eq("is_latest", true);
  }
  if (query.risk) {
    reportQuery = reportQuery.eq("overall_risk", query.risk);
  }
  if (query.status) {
    reportQuery = reportQuery.eq("status", query.status);
  }
  if (query.from) {
    reportQuery = reportQuery.gte("created_at", query.from);
  }
  if (query.to) {
    reportQuery = reportQuery.lte("created_at", query.to);
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    reportQuery = reportQuery.or(
      `created_at.lt.${c.created_at},and(created_at.eq.${c.created_at},id.lt.${c.id})`
    );
  }

  const { data: reports } = await reportQuery;

  const formatted = (reports ?? []).map((r) => {
    const pr = prMap.get(r.canonical_pr_id);
    const repo = pr ? (Array.isArray(pr.repo) ? pr.repo[0] : pr.repo) : null;
    const payload = r.report_payload as {
      plain_english_summary?: string;
      findings?: unknown[];
    } | null;

    return {
      id: r.id,
      canonical_pr_id: r.canonical_pr_id,
      version: r.version,
      is_latest: r.is_latest,
      supersedes_report_id: r.supersedes_report_id,
      status: r.status,
      overall_risk: r.overall_risk,
      partial_metadata: r.partial_metadata,
      summary: payload?.plain_english_summary ?? null,
      findings_count: Array.isArray(payload?.findings) ? payload.findings.length : 0,
      error_code: r.error_code,
      created_at: r.created_at,
      completed_at: r.completed_at,
      pr: pr
        ? {
            id: pr.id,
            pr_number: pr.pr_number,
            title: pr.title,
            html_url: pr.html_url,
            base_branch: pr.base_branch,
            head_branch: pr.head_branch,
            head_sha: pr.head_sha,
            author_github_login: pr.author_github_login,
            merged_at: pr.merged_at,
            lifecycle_state: pr.lifecycle_state,
            repo_id: repo?.id ?? pr.canonical_repo_id,
            repo_full_name: repo?.full_name ?? "unknown",
          }
        : null,
    };
  });

  const page = buildKeysetPage(formatted, query.limit);
  return {
    message: "Reports retrieved",
    data: page,
  };
});
