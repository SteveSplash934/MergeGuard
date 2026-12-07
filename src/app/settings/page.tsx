import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SettingsClient } from "@/components/dashboard/settings-client";
import { requireSession } from "@/lib/auth-session";
import { getServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  let session;
  try {
    session = await requireSession();
  } catch {
    redirect("/sign-in");
  }

  const appSlug = getServerEnv().GITHUB_APP_SLUG;
  const installUrl = `https://github.com/apps/${appSlug}/installations/new`;

  return (
    <AppShell userEmail={session.user.email} userName={session.user.name}>
      <SettingsClient installUrl={installUrl} />
    </AppShell>
  );
}
