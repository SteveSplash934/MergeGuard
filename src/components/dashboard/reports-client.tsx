"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AnalysisStatusBadge, RiskBadge } from "@/components/risk-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ReportListItem {
  id: string;
  version: number;
  is_latest: boolean;
  status: string;
  overall_risk: string | null;
  findings_count: number;
  created_at: string;
  pr: {
    pr_number: number;
    title: string;
    repo_full_name: string;
  } | null;
}

export function ReportsClient() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [risk, setRisk] = useState(searchParams.get("risk") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [repoId, setRepoId] = useState(searchParams.get("repo_id") ?? "");
  const [fromDate, setFromDate] = useState(searchParams.get("from")?.slice(0, 10) ?? "");
  const [toDate, setToDate] = useState(searchParams.get("to")?.slice(0, 10) ?? "");

  const [items, setItems] = useState<ReportListItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [repos, setRepos] = useState<Array<{ id: string; full_name: string }>>([]);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/repos?limit=100");
        const j = await r.json();
        if (j.success) setRepos(j.data.items ?? []);
      } catch {
        // Ignore dropdown load errors
      }
    })();
  }, []);

  const fetchReports = useCallback(
    async (cursor?: string | null, append = false) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams(searchParams.toString());
        if (cursor) params.set("cursor", cursor);
        else params.delete("cursor");

        const res = await fetch(`/api/reports?${params.toString()}`);
        const json = await res.json();
        if (!json.success) {
          setErrorMsg(json.error?.message || "Failed to load reports");
        } else {
          setItems((prev) => (append ? [...prev, ...json.data.items] : json.data.items));
          setNextCursor(json.data.next_cursor ?? null);
        }
      } catch {
        setErrorMsg("Unable to fetch reports");
      } finally {
        setLoading(false);
      }
    },
    [searchParams]
  );

  useEffect(() => {
    void fetchReports(null, false);
  }, [fetchReports]);

  function applyFilters() {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (risk) params.set("risk", risk);
    if (status) params.set("status", status);
    if (repoId) params.set("repo_id", repoId);
    if (fromDate) params.set("from", new Date(fromDate).toISOString());
    if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999Z`).toISOString());
    router.push(`/reports${params.toString() ? `?${params.toString()}` : ""}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Reports</h1>
        <p className="text-sm text-zinc-500">
          Searchable post-merge risk analyses and immutable rerun history.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Input
              placeholder="PR # or title..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              aria-label="Repository"
              value={repoId}
              onChange={(e) => setRepoId(e.target.value)}
              className="h-9 rounded-md border border-zinc-200 bg-white px-2 text-sm"
            >
              <option value="">All repositories</option>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Risk level"
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
              className="h-9 rounded-md border border-zinc-200 bg-white px-2 text-sm"
            >
              <option value="">All risk levels</option>
              <option value="Low">Low</option>
              <option value="Medium">Medium</option>
              <option value="High">High</option>
              <option value="Critical">Critical</option>
            </select>
            <select
              aria-label="Analysis status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border border-zinc-200 bg-white px-2 text-sm"
            >
              <option value="">All statuses</option>
              <option value="queued">queued</option>
              <option value="analyzing">analyzing</option>
              <option value="delayed">delayed</option>
              <option value="completed">completed</option>
              <option value="partial">partial</option>
              <option value="failed">failed</option>
            </select>
            <Input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <div className="flex gap-2">
              <Input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
              <Button onClick={applyFilters}>Apply</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-5">
          {loading && items.length === 0 ? (
            <div className="py-8 text-center text-sm text-zinc-500">Loading reports...</div>
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-zinc-500">
              No reports match the selected filters.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pull Request</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Risk</TableHead>
                  <TableHead>Findings</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Link
                        href={`/reports/${item.id}`}
                        className="font-medium text-zinc-900 hover:underline"
                      >
                        {item.pr?.repo_full_name ?? "repo"} #{item.pr?.pr_number}:{" "}
                        {item.pr?.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs">v{item.version}</span>
                        {item.is_latest && <Badge variant="secondary">Latest</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <AnalysisStatusBadge status={item.status} />
                    </TableCell>
                    <TableCell>
                      <RiskBadge risk={item.overall_risk} />
                    </TableCell>
                    <TableCell>{item.findings_count}</TableCell>
                    <TableCell className="text-xs text-zinc-500">
                      {new Date(item.created_at).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {nextCursor && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => fetchReports(nextCursor, true)}
              >
                Load More
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
