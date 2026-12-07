"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Trash2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

interface AccountData {
  user: {
    id: string;
    name: string;
    email: string;
  };
  installations: Array<{
    id: string;
    github_installation_id: number;
    account_login: string;
    account_type: string;
    is_active: boolean;
  }>;
  active_subscriptions: number;
}

export function SettingsClient({ installUrl }: { installUrl: string }) {
  const router = useRouter();
  const [account, setAccount] = useState<AccountData | null>(null);
  const [name, setName] = useState("");
  const [phrase, setPhrase] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    const res = await fetch("/api/account");
    const json = await res.json();
    if (json.success) {
      setAccount(json.data);
      setName(json.data.user.name);
    } else {
      setErrorMsg(json.error?.message || "Failed to load account");
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Update failed");
      } else {
        setStatusMsg("Profile updated.");
        await loadAccount();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleReauth() {
    await authClient.signIn.social({
      provider: "github",
      callbackURL: "/settings",
    });
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation_phrase: phrase }),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error?.message || "Account deletion failed");
      } else {
        router.push("/sign-in");
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Account Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile, connected GitHub App installations, and account lifecycle.
        </p>
      </div>

      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}
      {statusMsg && (
        <Alert>
          <AlertDescription>{statusMsg}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveName} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Email</label>
              <Input value={account?.user.email ?? ""} disabled />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Display Name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button type="submit" size="sm" className="w-full sm:w-auto" disabled={saving}>
              {saving ? "Saving..." : "Save Profile"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">GitHub App Installations</CardTitle>
            <CardDescription>
              Active repository subscriptions: {account?.active_subscriptions ?? 0}
            </CardDescription>
          </div>
          <a href={installUrl} target="_blank" rel="noreferrer">
            <Button variant="outline" size="sm" className="w-full sm:w-auto">
              Connect Installation
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>
        </CardHeader>
        <CardContent className="space-y-2">
          {(account?.installations ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No GitHub App installations linked.</p>
          ) : (
            account?.installations.map((inst) => (
              <div
                key={inst.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground break-all">
                    {inst.account_login}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {inst.account_type} &middot; ID {inst.github_installation_id}
                  </div>
                </div>
                <Badge variant={inst.is_active ? "low" : "destructive"}>
                  {inst.is_active ? "active" : "inactive"}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-base text-destructive">
            Danger Zone — Delete Account
          </CardTitle>
          <CardDescription>
            Requires a fresh GitHub re-authentication (within 5 minutes) and typing{" "}
            <span className="font-mono font-semibold text-foreground">DELETE MY ACCOUNT</span>.
            Orphaned repository webhooks and unshared reports are removed while shared reports remain for active co-subscribers.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="warning">
            <AlertTitle>Step 1: Fresh Re-Authentication</AlertTitle>
            <AlertDescription className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <span>Re-authenticate with GitHub if your session is older than 5 minutes.</span>
              <Button
                variant="outline"
                size="sm"
                className="w-full sm:w-auto shrink-0"
                onClick={handleReauth}
              >
                Re-authenticate
              </Button>
            </AlertDescription>
          </Alert>
          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground">
              Step 2: Type DELETE MY ACCOUNT to confirm
            </label>
            <Input
              placeholder="DELETE MY ACCOUNT"
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
            />
          </div>
          <Button
            variant="destructive"
            className="w-full sm:w-auto"
            disabled={deleting || phrase !== "DELETE MY ACCOUNT"}
            onClick={handleDeleteAccount}
          >
            <Trash2 className="h-4 w-4" />
            {deleting ? "Deleting..." : "Permanently Delete Account"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
