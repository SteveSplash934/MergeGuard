import { beforeEach, describe, expect, it, vi } from "vitest";
import { meetsRiskThreshold, processEmailRecord } from "@/workers/send-email";

const mockUpsert = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServiceClient: () => ({
    from: (table: string) => {
      if (table === "pr_reports") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "rep-1",
                  status: "completed",
                  overall_risk: "High",
                  report_payload: {
                    schema_version: "v1",
                    overall_risk: "High",
                    plain_english_summary: "Breaking API change",
                    findings: [],
                    recommended_actions: ["Notify clients"],
                    stakeholder_release_notes: "API updated.",
                  },
                },
              }),
            }),
          }),
        };
      }
      if (table === "canonical_prs") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "pr-1",
                  pr_number: 12,
                  title: "Refactor endpoint",
                  html_url: "https://github.com/acme/api/pull/12",
                  lifecycle_state: "active",
                  repo: { full_name: "acme/api" },
                },
              }),
            }),
          }),
        };
      }
      if (table === "user_repo_subscriptions") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  eq: async () => ({
                    data: [
                      { id: "sub-1", email_enabled: true, min_risk_level: "Medium" },
                      { id: "sub-2", email_enabled: true, min_risk_level: "Critical" },
                    ],
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "subscription_recipients") {
        return {
          select: () => ({
            in: async () => ({
              data: [
                { user_id: "u1", recipient: { id: "u1", email: "u1@example.com" } },
              ],
            }),
          }),
        };
      }
      if (table === "report_deliveries") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
            }),
          }),
          upsert: (vals: unknown) => {
            mockUpsert(vals);
            return Promise.resolve({ error: null });
          },
          update: (vals: unknown) => {
            mockUpdate(vals);
            return { eq: () => ({ eq: async () => ({ error: null }) }) };
          },
        };
      }
      return {};
    },
  }),
}));

describe("Email threshold gating and Resend fan-out", () => {
  beforeEach(() => {
    mockUpsert.mockReset();
    mockUpdate.mockReset();
  });

  it("enforces risk threshold ordering Low < Medium < High < Critical", () => {
    expect(meetsRiskThreshold("High", "Medium")).toBe(true);
    expect(meetsRiskThreshold("High", "High")).toBe(true);
    expect(meetsRiskThreshold("High", "Critical")).toBe(false);
    expect(meetsRiskThreshold("Low", "Medium")).toBe(false);
  });

  it("marks delivery failed when Resend throws without altering pr_reports", async () => {
    await expect(
      processEmailRecord(
        {
          messageId: "e1",
          receiptHandle: "rh1",
          body: JSON.stringify({
            reportId: "rep-1",
            canonicalPrId: "pr-1",
            canonicalRepoId: "repo-1",
            overallRisk: "High",
            isRerun: false,
          }),
        },
        async () => {
          throw new Error("RESEND_RATE_LIMIT");
        }
      )
    ).rejects.toThrow("PARTIAL_EMAIL_DELIVERY_FAILURE");

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", last_error_code: "RESEND_RATE_LIMIT" })
    );
  });
});
