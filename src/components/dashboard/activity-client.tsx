"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface AuditRow {
  id: string;
  action: string;
  resource_type: string;
  repo_full_name: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export function ActivityClient() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLogs = useCallback(async (cursor?: string | null, append = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const res = await fetch(`/api/audit-logs${qs}`);
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Failed to load activity");
      } else {
        setRows((prev) => (append ? [...prev, ...json.data.items] : json.data.items));
        setNextCursor(json.data.next_cursor ?? null);
      }
    } catch {
      setErrorMsg("Unable to fetch audit log");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Activity / Audit Log
        </h1>
        <p className="text-sm text-muted-foreground">
          Append-only record of your actions and permitted repository monitoring transitions.
        </p>
      </div>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audit Trail</CardTitle>
          <CardDescription>Ordered newest first (retention: 365 days by default).</CardDescription>
        </CardHeader>
        <CardContent>
          {loading && rows.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Loading activity...
            </div>
          ) : rows.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No audit events recorded yet.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="space-y-3 md:hidden">
                {rows.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border border-border bg-background p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline" className="font-mono">
                        {r.action}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{r.resource_type}</span>
                    </div>
                    {r.repo_full_name && (
                      <div className="text-sm font-medium text-foreground break-all">
                        {r.repo_full_name}
                      </div>
                    )}
                    <div className="font-mono text-xs text-muted-foreground break-all">
                      {JSON.stringify(r.metadata)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead>Resource</TableHead>
                      <TableHead>Repository</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead>Timestamp</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Badge variant="outline" className="font-mono">
                            {r.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {r.resource_type}
                        </TableCell>
                        <TableCell className="text-sm">{r.repo_full_name ?? "—"}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {JSON.stringify(r.metadata)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
          {nextCursor && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                disabled={loading}
                onClick={() => loadLogs(nextCursor, true)}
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
