import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActivityClient } from "@/components/dashboard/activity-client";
import { requireSession } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  let session;
  try {
    session = await requireSession();
  } catch {
    redirect("/sign-in");
  }

  return (
    <AppShell userEmail={session.user.email} userName={session.user.name}>
      <ActivityClient />
    </AppShell>
  );
}
