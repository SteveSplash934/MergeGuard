import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ReportDetailClient } from "@/components/dashboard/report-detail-client";
import { requireSession } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function ReportDetailPage({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  let session;
  try {
    session = await requireSession();
  } catch {
    redirect("/sign-in");
  }

  const { reportId } = await params;

  return (
    <AppShell userEmail={session.user.email} userName={session.user.name}>
      <ReportDetailClient reportId={reportId} />
    </AppShell>
  );
}
