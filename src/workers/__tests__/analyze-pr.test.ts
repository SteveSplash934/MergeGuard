import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRpc = vi.fn();
const mockUpdate = vi.fn();
const mockEnqueueEmail = vi.fn();
const mockRunBedrock = vi.fn();

vi.mock("@/lib/aws/sqs", () => ({
  enqueueEmailJob: (...args: unknown[]) => mockEnqueueEmail(...args),
}));

vi.mock("@/lib/github/app", () => ({
  getInstallationOctokit: async () => ({
    rest: {
      pulls: {
        get: async () => ({ data: { body: "PR body" } }),
        listFiles: async () => ({
          data: [
            {
              filename: "src/index.ts",
              patch: "@@ -1,2 +1,3 @@\n+export const x = 1;",
            },
          ],
        }),
      },
    },
  }),
}));

vi.mock("@/lib/analysis/bedrock", () => ({
  runBedrockAnalysis: (...args: unknown[]) => mockRunBedrock(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServiceClient: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      if (table === "pr_reports") {
        return {
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) {
              return {
                in: () => ({
                  in: () => ({
                    gte: async () => ({ count: 2 }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "rep-1",
                    version: 1,
                    status: "queued",
                    canonical_pr_id: "pr-1",
                  },
                }),
              }),
            };
          },
          update: (vals: unknown) => {
            mockUpdate(vals);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "canonical_prs") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "pr-1",
                  title: "Add feature",
                  base_branch: "main",
                  head_branch: "feat/x",
                  lifecycle_state: "active",
                },
              }),
              then: (cb: (val: unknown) => void) =>
                cb({ data: [{ id: "pr-1" }] }),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

import { handler } from "@/workers/analyze-pr";

describe("SQS analyze-pr worker", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockUpdate.mockReset();
    mockEnqueueEmail.mockReset();
    mockRunBedrock.mockReset();
  });

  it("analyzes PR, promotes latest monotonically, and enqueues email after commit", async () => {
    mockRpc.mockResolvedValue({ error: null });
    mockRunBedrock.mockResolvedValue({
      payload: {
        schema_version: "v1",
        overall_risk: "Medium",
        plain_english_summary: "Safe change",
        findings: [],
        recommended_actions: [],
        stakeholder_release_notes: "Shipped x.",
      },
      modelId: "global.anthropic.claude-haiku-5-5",
      promptVersion: "v1",
      inputTokens: 120,
      outputTokens: 60,
    });

    const result = await handler({
      Records: [
        {
          messageId: "m1",
          receiptHandle: "rh1",
          body: JSON.stringify({
            reportId: "rep-1",
            canonicalPrId: "pr-1",
            canonicalRepoId: "repo-1",
            githubInstallationId: 123,
            owner: "acme",
            repo: "api",
            prNumber: 9,
          }),
        },
      ],
    });

    expect(result.batchItemFailures).toEqual([]);
    expect(mockRpc).toHaveBeenCalledWith(
      "complete_report_and_promote_latest",
      expect.objectContaining({ p_report_id: "rep-1", p_overall_risk: "Medium" })
    );
    expect(mockEnqueueEmail).toHaveBeenCalledWith(
      expect.objectContaining({ reportId: "rep-1", overallRisk: "Medium" })
    );
  });
});
