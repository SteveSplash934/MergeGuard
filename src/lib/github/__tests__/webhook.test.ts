import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyGitHubWebhookSignature } from "@/lib/github/webhook-verify";

const mockEnqueue = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock("@/lib/aws/sqs", () => ({
  enqueueAnalysisJob: (...args: unknown[]) => mockEnqueue(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServiceClient: () => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  }),
}));

import { POST } from "@/app/api/webhooks/github/route";

function signPayload(body: string, secret: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
}

describe("GitHub webhook verification and contract", () => {
  beforeEach(() => {
    process.env.GITHUB_WEBHOOK_SECRET = "test-webhook-secret";
    mockEnqueue.mockReset();
    mockSupabaseFrom.mockReset();
  });

  it("verifies HMAC-SHA256 using timingSafeEqual", () => {
    const raw = Buffer.from('{"hello":"world"}');
    const sig = signPayload(raw.toString(), "test-webhook-secret");
    expect(verifyGitHubWebhookSignature(raw, sig, "test-webhook-secret")).toBe(true);
    expect(verifyGitHubWebhookSignature(raw, "sha256=bad", "test-webhook-secret")).toBe(false);
  });

  it("returns 401 for invalid webhook signature", async () => {
    const req = new NextRequest("http://localhost/api/webhooks/github", {
      method: "POST",
      headers: {
        "x-hub-signature-256": "sha256=invalid",
        "x-github-delivery": "deliv-1",
        "x-github-event": "pull_request",
      },
      body: JSON.stringify({ action: "closed" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 200 no-op for unhandled verified events", async () => {
    mockSupabaseFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
      insert: async () => ({ error: null }),
    }));

    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const req = new NextRequest("http://localhost/api/webhooks/github", {
      method: "POST",
      headers: {
        "x-hub-signature-256": signPayload(body, "test-webhook-secret"),
        "x-github-delivery": "deliv-ping",
        "x-github-event": "ping",
      },
      body,
    });
    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.outcome).toBe("ignored_noop");
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});
