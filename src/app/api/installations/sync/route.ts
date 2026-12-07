import { parseJsonBody, withApiHandler } from "@/lib/api/handler";
import { getUserGitHubToken, requireSession } from "@/lib/auth-session";
import { syncUserGitHubInstallationsAndRepos } from "@/lib/github/sync";
import { syncInstallationsSchema } from "@/lib/schemas/repos";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const POST = withApiHandler(async (req) => {
  const session = await requireSession(req);
  const body = await parseJsonBody(req, syncInstallationsSchema);
  const token = await getUserGitHubToken(session.user.id);
  const supabase = getSupabaseServiceClient();

  const result = await syncUserGitHubInstallationsAndRepos(
    supabase,
    session.user.id,
    token,
    body.installation_id
  );

  return {
    message: "GitHub installations and repositories synchronized",
    data: result,
  };
});
