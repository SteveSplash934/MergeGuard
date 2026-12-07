import { redirect } from "next/navigation";
import { getUserGitHubToken, requireSession } from "@/lib/auth-session";
import { syncUserGitHubInstallationsAndRepos } from "@/lib/github/sync";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SetupGitHubPage({
  searchParams,
}: {
  searchParams: Promise<{ installation_id?: string }>;
}) {
  let session;
  try {
    session = await requireSession();
  } catch {
    redirect("/sign-in");
  }

  const params = await searchParams;
  const parsedHint = params.installation_id ? Number(params.installation_id) : undefined;
  const installationHint =
    parsedHint && Number.isInteger(parsedHint) && parsedHint > 0 ? parsedHint : undefined;

  const supabase = getSupabaseServiceClient();
  const token = await getUserGitHubToken(session.user.id);

  // Server-side ownership verification via GET /user/installations (ADR-001)
  await syncUserGitHubInstallationsAndRepos(
    supabase,
    session.user.id,
    token,
    installationHint
  );

  redirect("/repositories");
}
