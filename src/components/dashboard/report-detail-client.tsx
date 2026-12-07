"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, RotateCw } from "lucide-react";
import {
  AnalysisStatusBadge,
  DeliveryStatusBadge,
  RiskBadge,
} from "@/components/risk-badges";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ReportDetailResponse {
  report: {
    id: string;
    version: number;
    is_latest: boolean;
    supersedes_report_id: string | null;
    status: string;
    overall_risk: string | null;
    error_code: string | null;
    created_at: string;
    completed_at: string | null;
    partial_metadata: {
      analyzed_count: number;
      skipped_count: number;
      skipped_paths: string[];
    } | null;
    report_payload: {
      plain_english_summary: string;
      findings: Array<{
        category: string;
        severity: string;
        file_path: string;
        start_line: number;
        end_line: number;
        uncertain: boolean;
        explanation: string;
        recommended_action: string;
      }>;
      recommended_actions: string[];
      stakeholder_release_notes: string;
    } | null;
  };
  pr: {
    pr_number: number;
    title: string;
    html_url: string;
    base_branch: string;
    head_branch: string;
    author_github_login: string;
    repo: { full_name: string } | null;
  };
  versions: Array<{
    id: string;
    version: number;
    is_latest: boolean;
    status: string;
  }>;
  deliveries: Array<{
    id: string;
    recipient_name: string;
    recipient_email: string | null;
    status: string;
    attempt_count: number;
    last_error_code: string | null;
    sent_at: string | null;
  }>;
  can_rerun: boolean;
}

export function ReportDetailClient({ reportId }: { reportId: string }) {
  const router = useRouter();
  const [data, setData] = useState<ReportDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rerunning, setRerunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/reports/${reportId}`);
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Unable to load report");
      } else {
        setData(json.data);
      }
    } catch {
      setErrorMsg("Unable to fetch report");
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleRerun() {
    setRerunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/reports/${reportId}/rerun`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Rerun request failed");
      } else if (json.data?.id) {
        router.push(`/reports/${json.data.id}`);
      }
    } finally {
      setRerunning(false);
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">Loading report...</div>
    );
  }

  if (!data) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{errorMsg || "Report not found"}</AlertDescription>
      </Alert>
    );
  }

  const { report, pr, versions, deliveries, can_rerun } = data;
  const hasInFlightVersion = versions.some((v) =>
    ["queued", "analyzing", "delayed"].includes(v.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/reports" className="text-xs text-muted-foreground hover:underline">
              Reports
            </Link>
            <span className="text-xs text-muted-foreground">/</span>
            <span className="text-xs text-muted-foreground break-all">
              {pr.repo?.full_name}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground break-words">
            #{pr.pr_number} {pr.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <RiskBadge risk={report.overall_risk} />
            <AnalysisStatusBadge status={report.status} />
            <Badge variant="outline" className="font-mono">
              v{report.version}
            </Badge>
            {report.is_latest && <Badge variant="secondary">Latest</Badge>}
            <span className="text-xs text-muted-foreground break-all">
              {pr.head_branch} &rarr; {pr.base_branch} &middot; by {pr.author_github_login}
            </span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <select
            aria-label="Report version"
            value={report.id}
            onChange={(e) => router.push(`/reports/${e.target.value}`)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version} {v.is_latest ? "(Latest)" : ""} — {v.status}
              </option>
            ))}
          </select>

          <a href={pr.html_url} target="_blank" rel="noreferrer">
            <Button variant="outline" size="sm" className="w-full sm:w-auto">
              GitHub PR
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>

          {can_rerun && (
            <Button
              size="sm"
              className="w-full sm:w-auto"
              disabled={rerunning || hasInFlightVersion}
              onClick={handleRerun}
            >
              <RotateCw className={`h-3.5 w-3.5 ${rerunning ? "animate-spin" : ""}`} />
              {hasInFlightVersion ? "Analysis In Progress" : "Rerun Analysis"}
            </Button>
          )}
        </div>
      </div>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      {report.status === "partial" && report.partial_metadata && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4 inline mr-2" />
          <AlertTitle>Partial Analysis</AlertTitle>
          <AlertDescription className="break-words">
            Analyzed {report.partial_metadata.analyzed_count} prioritized file(s); skipped{" "}
            {report.partial_metadata.skipped_count} file(s):{" "}
            <span className="font-mono text-xs break-all">
              {report.partial_metadata.skipped_paths.join(", ")}
            </span>
          </AlertDescription>
        </Alert>
      )}

      {report.status === "failed" && (
        <Alert variant="destructive">
          <AlertTitle>Analysis Failed ({report.error_code ?? "ERROR"})</AlertTitle>
          <AlertDescription>
            Processing could not complete within bounded retries. Admins/maintainers can trigger a manual rerun once upstream conditions stabilize.
          </AlertDescription>
        </Alert>
      )}

      {report.report_payload && (
        <>
          <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Plain-English Risk Summary</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-foreground/90">
                {report.report_payload.plain_english_summary}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Stakeholder Release Notes</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-foreground/90">
                {report.report_payload.stakeholder_release_notes}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Findings ({report.report_payload.findings.length})
              </CardTitle>
              <CardDescription>
                Line-referenced findings across the six MergeGuard risk categories (source excerpts omitted by policy).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {report.report_payload.findings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No high-signal risks identified.</p>
              ) : (
                report.report_payload.findings.map((f, idx) => (
                  <div
                    key={`${f.file_path}-${idx}`}
                    className="rounded-lg border border-border bg-background p-4 space-y-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <RiskBadge risk={f.severity} />
                        <Badge variant="outline">{f.category}</Badge>
                        {f.uncertain && <Badge variant="warning">uncertain</Badge>}
                      </div>
                      <span className="font-mono text-xs text-muted-foreground break-all">
                        {f.file_path}:{f.start_line}-{f.end_line}
                      </span>
                    </div>
                    <p className="text-sm text-foreground">{f.explanation}</p>
                    <p className="text-xs text-muted-foreground">
                      <strong className="text-foreground">Recommended action:</strong>{" "}
                      {f.recommended_action}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {report.report_payload.recommended_actions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recommended Actions</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-5 space-y-1 text-sm text-foreground/90">
                  {report.report_payload.recommended_actions.map((act, i) => (
                    <li key={i}>{act}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Email Delivery Statuses</CardTitle>
          <CardDescription>
            Independent Resend delivery tracking for active subscription recipients.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {deliveries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No email notifications queued for this report version.
            </p>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {deliveries.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-border bg-background p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-foreground text-sm">
                        {d.recipient_name}
                      </div>
                      <DeliveryStatusBadge status={d.status} />
                    </div>
                    {d.recipient_email && (
                      <div className="text-xs text-muted-foreground break-all">
                        {d.recipient_email}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Attempts: {d.attempt_count}</span>
                      <span>
                        {d.last_error_code ??
                          (d.sent_at ? new Date(d.sent_at).toLocaleString() : "—")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Attempts</TableHead>
                      <TableHead>Error / Sent At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deliveries.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>
                          <div className="font-medium text-foreground">{d.recipient_name}</div>
                          {d.recipient_email && (
                            <div className="text-xs text-muted-foreground">{d.recipient_email}</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <DeliveryStatusBadge status={d.status} />
                        </TableCell>
                        <TableCell>{d.attempt_count}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {d.last_error_code ??
                            (d.sent_at ? new Date(d.sent_at).toLocaleString() : "—")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
