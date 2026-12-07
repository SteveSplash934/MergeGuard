import { parseSearchParams, withApiHandler } from "@/lib/api/handler";
import { buildKeysetPage, decodeCursor } from "@/lib/api/pagination";
import { requireSession } from "@/lib/auth-session";
import { listAuditLogsQuerySchema } from "@/lib/schemas/reports";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const GET = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const query = parseSearchParams(req, listAuditLogsQuerySchema);
  const supabase = getSupabaseServiceClient();

  const { data: activeSubs } = await supabase
    .from("user_repo_subscriptions")
    .select("canonical_repo_id")
    .eq("user_id", session.user.id)
    .eq("enabled", true)
    .eq("status", "active");

  const activeRepoIds = (activeSubs ?? []).map((s) => s.canonical_repo_id as string);

  let dbQuery = supabase
    .from("audit_logs")
    .select(
      "id, actor_user_id, canonical_repo_id, action, resource_type, resource_id, metadata, created_at, repo:github_repositories(id, full_name)"
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(query.limit + 1);

  if (activeRepoIds.length > 0) {
    dbQuery = dbQuery.or(
      `actor_user_id.eq.${session.user.id},canonical_repo_id.in.(${activeRepoIds.join(",")})`
    );
  } else {
    dbQuery = dbQuery.eq("actor_user_id", session.user.id);
  }

  if (query.action) {
    dbQuery = dbQuery.eq("action", query.action);
  }
  if (query.resource_type) {
    dbQuery = dbQuery.eq("resource_type", query.resource_type);
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    dbQuery = dbQuery.or(
      `created_at.lt.${c.created_at},and(created_at.eq.${c.created_at},id.lt.${c.id})`
    );
  }

  const { data: rows } = await dbQuery;
  const formatted = (rows ?? []).map((row) => {
    const repo = Array.isArray(row.repo) ? row.repo[0] : row.repo;
    return {
      id: row.id,
      actor_user_id: row.actor_user_id,
      canonical_repo_id: row.canonical_repo_id,
      repo_full_name: repo?.full_name ?? null,
      action: row.action,
      resource_type: row.resource_type,
      resource_id: row.resource_id,
      metadata: row.metadata,
      created_at: row.created_at,
    };
  });

  return {
    message: "Audit logs retrieved",
    data: buildKeysetPage(formatted, query.limit),
  };
});
