"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface RecipientUser {
  id: string;
  name: string;
  email: string;
}

interface RepoItem {
  id: string;
  full_name: string;
  visibility: string;
  default_branch: string;
  webhook_active: boolean;
  subscription: {
    id: string | null;
    enabled: boolean;
    status: string;
    email_enabled: boolean;
    min_risk_level: "Low" | "Medium" | "High" | "Critical";
    recipients: RecipientUser[];
  };
}

export function RepositoriesClient({ installUrl }: { installUrl: string }) {
  const [repos, setRepos] = useState<RepoItem[]>([]);
  const [availableUsers, setAvailableUsers] = useState<RecipientUser[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRepos = useCallback(async (q = "") => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = q ? `?search=${encodeURIComponent(q)}` : "";
      const res = await fetch(`/api/repos${qs}`);
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Failed to load repositories");
      } else {
        setRepos(json.data.items ?? []);
        setAvailableUsers(json.data.available_recipients ?? []);
      }
    } catch {
      setErrorMsg("Unable to reach repositories API");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos]);

  async function handleSync() {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/installations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Sync failed");
      } else {
        await loadRepos(search);
      }
    } finally {
      setSyncing(false);
    }
  }

  async function patchSubscription(
    repoId: string,
    payload: {
      enabled?: boolean;
      email_enabled?: boolean;
      min_risk_level?: "Low" | "Medium" | "High" | "Critical";
      recipient_user_ids?: string[];
    }
  ) {
    setSavingId(repoId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/repos/${repoId}/subscription`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Update failed");
      } else {
        await loadRepos(search);
      }
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Repositories</h1>
          <p className="text-sm text-muted-foreground">
            Admin/maintainer repositories eligible for post-merge monitoring and email briefs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1 sm:flex-none"
            onClick={handleSync}
            disabled={syncing}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync GitHub"}
          </Button>
          <a href={installUrl} target="_blank" rel="noreferrer" className="flex-1 sm:flex-none">
            <Button size="sm" className="w-full sm:w-auto">
              Install GitHub App
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>
        </div>
      </div>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">Connected Repositories</CardTitle>
            <CardDescription>
              Email recipients are restricted to active registered MergeGuard users.
            </CardDescription>
          </div>
          <div className="flex w-full sm:w-auto gap-2">
            <Input
              placeholder="Filter owner/repo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 sm:w-56"
            />
            <Button variant="outline" size="sm" onClick={() => loadRepos(search)}>
              Search
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Loading repositories...
            </div>
          ) : repos.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No repositories found. Install the MergeGuard GitHub App and click Sync GitHub.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="space-y-3 md:hidden">
                {repos.map((repo) => {
                  const busy = savingId === repo.id;
                  const selectedIds = new Set(repo.subscription.recipients.map((r) => r.id));
                  return (
                    <div
                      key={repo.id}
                      className="rounded-lg border border-border bg-background p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-foreground break-all">
                            {repo.full_name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <Badge variant="outline">{repo.visibility}</Badge>
                            <Badge variant="secondary">{repo.subscription.status}</Badge>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                          <span className="text-xs font-medium">Monitor</span>
                          <Switch
                            aria-label={`Monitor ${repo.full_name}`}
                            checked={repo.subscription.enabled}
                            disabled={busy}
                            onCheckedChange={(next) =>
                              patchSubscription(repo.id, { enabled: next })
                            }
                          />
                        </div>
                        <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                          <span className="text-xs font-medium">Email</span>
                          <Switch
                            aria-label={`Email alerts for ${repo.full_name}`}
                            checked={repo.subscription.email_enabled}
                            disabled={busy}
                            onCheckedChange={(next) =>
                              patchSubscription(repo.id, { email_enabled: next })
                            }
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Min Risk</span>
                        <select
                          aria-label={`Minimum risk for ${repo.full_name}`}
                          disabled={busy}
                          value={repo.subscription.min_risk_level}
                          onChange={(e) =>
                            patchSubscription(repo.id, {
                              min_risk_level: e.target.value as
                                | "Low"
                                | "Medium"
                                | "High"
                                | "Critical",
                            })
                          }
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value="Low">Low</option>
                          <option value="Medium">Medium</option>
                          <option value="High">High</option>
                          <option value="Critical">Critical</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-muted-foreground">
                          Recipients (Account Users)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {availableUsers.map((u) => {
                            const active = selectedIds.has(u.id);
                            return (
                              <button
                                key={u.id}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const next = new Set(selectedIds);
                                  if (active) next.delete(u.id);
                                  else next.add(u.id);
                                  void patchSubscription(repo.id, {
                                    recipient_user_ids: [...next],
                                  });
                                }}
                                className={`rounded-md border px-2 py-1 text-xs transition-colors break-all ${
                                  active
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-card text-foreground hover:bg-muted"
                                }`}
                              >
                                {u.email}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Repository</TableHead>
                      <TableHead>Monitor</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Min Risk</TableHead>
                      <TableHead>Recipients (Account Users)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {repos.map((repo) => {
                      const busy = savingId === repo.id;
                      const selectedIds = new Set(repo.subscription.recipients.map((r) => r.id));
                      return (
                        <TableRow key={repo.id}>
                          <TableCell>
                            <div className="font-medium text-foreground">{repo.full_name}</div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <Badge variant="outline">{repo.visibility}</Badge>
                              <Badge variant="secondary">{repo.subscription.status}</Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Switch
                              aria-label={`Monitor ${repo.full_name}`}
                              checked={repo.subscription.enabled}
                              disabled={busy}
                              onCheckedChange={(next) =>
                                patchSubscription(repo.id, { enabled: next })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Switch
                              aria-label={`Email alerts for ${repo.full_name}`}
                              checked={repo.subscription.email_enabled}
                              disabled={busy}
                              onCheckedChange={(next) =>
                                patchSubscription(repo.id, { email_enabled: next })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label={`Minimum risk for ${repo.full_name}`}
                              disabled={busy}
                              value={repo.subscription.min_risk_level}
                              onChange={(e) =>
                                patchSubscription(repo.id, {
                                  min_risk_level: e.target.value as
                                    | "Low"
                                    | "Medium"
                                    | "High"
                                    | "Critical",
                                })
                              }
                              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                            >
                              <option value="Low">Low</option>
                              <option value="Medium">Medium</option>
                              <option value="High">High</option>
                              <option value="Critical">Critical</option>
                            </select>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1.5">
                              {availableUsers.map((u) => {
                                const active = selectedIds.has(u.id);
                                return (
                                  <button
                                    key={u.id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      const next = new Set(selectedIds);
                                      if (active) next.delete(u.id);
                                      else next.add(u.id);
                                      void patchSubscription(repo.id, {
                                        recipient_user_ids: [...next],
                                      });
                                    }}
                                    className={`rounded-md border px-2 py-0.5 text-xs transition-colors ${
                                      active
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-border bg-card text-foreground hover:bg-muted"
                                    }`}
                                  >
                                    {u.email}
                                  </button>
                                );
                              })}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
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
