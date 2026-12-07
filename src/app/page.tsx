import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, MailWarning, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AnalysisStatusBadge, RiskBadge } from "@/components/risk-badges";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth-session";
import { getSupabaseServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  let session;
  try {
    session = await requireSession();
  } catch {
    redirect("/sign-in");
  }

  const supabase = getSupabaseServiceClient();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();

  const { data: activeSubs } = await supabase
    .from("user_repo_subscriptions")
    .select("canonical_repo_id")
    .eq("user_id", session.user.id)
    .eq("enabled", true)
    .eq("status", "active");

  const activeRepoIds = (activeSubs ?? []).map((s) => s.canonical_repo_id as string);

  const { data: recentPrs } = activeRepoIds.length
    ? await supabase
        .from("canonical_prs")
        .select("id, pr_number, title, canonical_repo_id, repo:github_repositories(full_name)")
        .in("canonical_repo_id", activeRepoIds)
        .neq("lifecycle_state", "purged")
    : { data: [] };

  const prMap = new Map((recentPrs ?? []).map((p) => [p.id as string, p]));
  const prIds = [...prMap.keys()];

  const { data: recentReports } = prIds.length
    ? await supabase
        .from("pr_reports")
        .select("id, canonical_pr_id, version, is_latest, status, overall_risk, error_code, created_at")
        .in("canonical_pr_id", prIds)
        .eq("is_latest", true)
        .gte("created_at", thirtyDaysAgo)
        .order("created_at", { ascending: false })
        .limit(50)
    : { data: [] };

  const reportList = recentReports ?? [];
  const highRiskReports = reportList.filter(
    (r) => r.overall_risk === "High" || r.overall_risk === "Critical"
  );
  const delayedOrFailed = reportList.filter(
    (r) => r.status === "delayed" || r.status === "failed"
  );

  const reportIds = reportList.map((r) => r.id as string);
  const { data: failedDeliveries } = reportIds.length
    ? await supabase
        .from("report_deliveries")
        .select("id, report_id, last_error_code")
        .in("report_id", reportIds)
        .eq("status", "failed")
    : { data: [] };

  return (
    <AppShell userEmail={session.user.email} userName={session.user.name}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Overview</h1>
            <p className="text-sm text-muted-foreground">
              30-day post-merge risk posture and pipeline health.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/repositories" className="flex-1 sm:flex-none">
              <Button variant="outline" size="sm" className="w-full sm:w-auto">
                Manage Repositories
              </Button>
            </Link>
            <Link href="/reports" className="flex-1 sm:flex-none">
              <Button size="sm" className="w-full sm:w-auto">
                View All Reports
              </Button>
            </Link>
          </div>
        </div>

        {delayedOrFailed.length > 0 && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4 inline mr-2" />
            <AlertTitle>
              {delayedOrFailed.length} analysis job(s) delayed or failed
            </AlertTitle>
            <AlertDescription>
              Daily repository caps or transient upstream limits affected recent merges.{" "}
              <Link href="/reports?status=failed" className="underline font-medium">
                Inspect failed reports
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {(failedDeliveries?.length ?? 0) > 0 && (
          <Alert variant="warning">
            <MailWarning className="h-4 w-4 inline mr-2" />
            <AlertTitle>{failedDeliveries?.length} email delivery failure(s)</AlertTitle>
            <AlertDescription>
              Report commits succeeded, but one or more Resend recipient deliveries failed. Open the affected report to inspect delivery status.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Watched Repositories</CardDescription>
              <CardTitle className="text-3xl">{activeRepoIds.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Active monitoring subscriptions
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Reports (30d)</CardDescription>
              <CardTitle className="text-3xl">{reportList.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Merged PRs analyzed
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>High / Critical (30d)</CardDescription>
              <CardTitle className="text-3xl text-orange-600 dark:text-orange-400">
                {highRiskReports.length}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground flex items-center gap-1">
              <ShieldAlert className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
              Requires engineering attention
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Delayed / Failed</CardDescription>
              <CardTitle className="text-3xl">{delayedOrFailed.length}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
              Pipeline exceptions (30d)
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Reports &amp; High-Risk Alerts</CardTitle>
            <CardDescription>
              Latest report versions across your monitored repositories.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {reportList.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No merged PR reports yet. Enable monitoring on a repository under{" "}
                <Link href="/repositories" className="underline text-primary">
                  Repositories
                </Link>{" "}
                and merge a pull request.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {reportList.slice(0, 10).map((r) => {
                  const pr = prMap.get(r.canonical_pr_id);
                  const repo = pr ? (Array.isArray(pr.repo) ? pr.repo[0] : pr.repo) : null;
                  return (
                    <div
                      key={r.id}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/reports/${r.id}`}
                          className="font-medium text-foreground hover:text-primary hover:underline block truncate"
                        >
                          {repo?.full_name ?? "repo"} #{pr?.pr_number}: {pr?.title}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          v{r.version} &middot; {new Date(r.created_at).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <AnalysisStatusBadge status={r.status} />
                        <RiskBadge risk={r.overall_risk} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
