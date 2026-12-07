"use client";

import Image from "next/image";
import { useState } from "react";
import { Github } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";

export default function SignInPage() {
  const [loading, setLoading] = useState(false);

  async function handleGitHubSignIn() {
    setLoading(true);
    try {
      await authClient.signIn.social({
        provider: "github",
        callbackURL: "/",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-3">
            <Image
              src="/mergeguard-icon.jpg"
              alt="MergeGuard"
              width={56}
              height={56}
              className="rounded-xl object-cover shadow-sm"
            />
          </div>
          <CardTitle className="text-xl">Sign in to MergeGuard</CardTitle>
          <CardDescription>
            Post-merge GitHub risk watchdog &amp; stakeholder release briefs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Button
            className="w-full"
            size="lg"
            onClick={handleGitHubSignIn}
            disabled={loading}
          >
            <Github className="h-4 w-4" />
            {loading ? "Redirecting to GitHub..." : "Continue with GitHub"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Access is scoped strictly to repositories where you hold GitHub admin or maintainer permissions.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
