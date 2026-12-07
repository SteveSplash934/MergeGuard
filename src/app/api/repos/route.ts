import { parseSearchParams, withApiHandler } from "@/lib/api/handler";
import { buildKeysetPage, decodeCursor } from "@/lib/api/pagination";
import { requireSession } from "@/lib/auth-session";
import { listReposQuerySchema } from "@/lib/schemas/repos";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const GET = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const query = parseSearchParams(req, listReposQuerySchema);
  const supabase = getSupabaseServiceClient();

  // Only list repositories belonging to installations owned by the authenticated user
  const { data: userInstallations } = await supabase
    .from("user_github_installations")
    .select("installation_id")
    .eq("user_id", session.user.id);

  const installationIds = (userInstallations ?? []).map((i) => i.installation_id as string);
  if (installationIds.length === 0) {
    return {
      message: "No connected repositories",
      data: { items: [], next_cursor: null },
    };
  }

  let dbQuery = supabase
    .from("github_repositories")
    .select("id, github_repo_id, owner, name, full_name, visibility, default_branch, last_synced_at, is_active, webhook_active, active_subscriber_count, created_at")
    .in("installation_id", installationIds)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(query.limit + 1);

  if (query.search) {
    dbQuery = dbQuery.ilike("full_name", `%${query.search}%`);
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    dbQuery = dbQuery.or(
      `created_at.lt.${c.created_at},and(created_at.eq.${c.created_at},id.lt.${c.id})`
    );
  }

  const { data: repos } = await dbQuery;
  const repoIds = (repos ?? []).map((r) => r.id as string);

  const { data: subs } = repoIds.length
    ? await supabase
        .from("user_repo_subscriptions")
        .select("id, canonical_repo_id, enabled, status, email_enabled, min_risk_level")
        .eq("user_id", session.user.id)
        .in("canonical_repo_id", repoIds)
    : { data: [] };

  const subIds = (subs ?? []).map((s) => s.id as string);
  const { data: recipients } = subIds.length
    ? await supabase
        .from("subscription_recipients")
        .select("subscription_id, user_id, recipient:user(id, name, email)")
        .in("subscription_id", subIds)
    : { data: [] };

  const subByRepo = new Map((subs ?? []).map((s) => [s.canonical_repo_id, s]));
  const recipientsBySub = new Map<string, Array<{ id: string; name: string; email: string }>>();
  for (const row of recipients ?? []) {
    const rec = Array.isArray(row.recipient) ? row.recipient[0] : row.recipient;
    if (!rec) continue;
    const list = recipientsBySub.get(row.subscription_id) ?? [];
    list.push({ id: rec.id, name: rec.name, email: rec.email });
    recipientsBySub.set(row.subscription_id, list);
  }

  const mapped = (repos ?? [])
    .map((r) => {
      const sub = subByRepo.get(r.id);
      return {
        ...r,
        subscription: sub
          ? {
              id: sub.id,
              enabled: sub.enabled,
              status: sub.status,
              email_enabled: sub.email_enabled,
              min_risk_level: sub.min_risk_level,
              recipients: recipientsBySub.get(sub.id) ?? [],
            }
          : {
              id: null,
              enabled: false,
              status: "inactive",
              email_enabled: true,
              min_risk_level: "Medium",
              recipients: [],
            },
      };
    })
    .filter((item) => {
      if (query.status === "enabled") return item.subscription.enabled;
      if (query.status === "disabled") return !item.subscription.enabled;
      return true;
    });

  const page = buildKeysetPage(mapped, query.limit);

  // Also return active registered MergeGuard users eligible for recipient selection (ADR-015)
  const { data: registeredUsers } = await supabase
    .from("user")
    .select("id, name, email")
    .order("name", { ascending: true })
    .limit(100);

  return {
    message: "Repositories retrieved",
    data: {
      ...page,
      available_recipients: registeredUsers ?? [],
    },
  };
});
