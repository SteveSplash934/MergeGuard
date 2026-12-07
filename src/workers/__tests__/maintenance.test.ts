import { describe, expect, it, vi } from "vitest";

const mockCanonicalUpdate = vi.fn();
const mockPrReportsDelete = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServiceClient: () => ({
    from: (table: string) => {
      if (table === "canonical_prs") {
        return {
          update: (vals: unknown) => {
            mockCanonicalUpdate(vals);
            return {
              eq: () => ({
                lt: () => ({ select: async () => ({ data: [{ id: "pr-arch-1" }] }) }),
                then: (cb: (v: unknown) => void) => cb({ error: null }),
              }),
            };
          },
          select: () => ({
            eq: () => ({
              lt: async () => ({ data: [{ id: "pr-purge-1" }] }),
            }),
          }),
        };
      }
      if (table === "user_report_access") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ last_accessed_at: "2020-01-01T00:00:00.000Z" }],
            }),
          }),
          delete: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === "pr_reports") {
        return {
          select: () => ({ eq: async () => ({ data: [{ id: "rep-old-1" }] }) }),
          delete: () => {
            mockPrReportsDelete();
            return { in: async () => ({ error: null }) };
          },
        };
      }
      if (table === "report_deliveries") {
        return { delete: () => ({ in: async () => ({ error: null }) }) };
      }
      if (table === "audit_logs") {
        return {
          delete: () => ({
            lt: () => ({ select: async () => ({ data: [{ id: "aud-1" }] }) }),
          }),
        };
      }
      if (table === "account_deletion_tombstones") {
        return { delete: () => ({ lt: async () => ({ error: null }) }) };
      }
      return {};
    },
  }),
}));

import { runRetentionCleanup } from "@/workers/retention-cleanup";

describe("EventBridge retention cleanup", () => {
  it("archives old active PRs and scrubs purged canonical PRs into tombstones", async () => {
    const res = await runRetentionCleanup();
    expect(res.archivedCount).toBe(1);
    expect(res.purgedPrCount).toBe(1);
    expect(res.purgedAuditCount).toBe(1);
    expect(mockPrReportsDelete).toHaveBeenCalledTimes(1);
    expect(mockCanonicalUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "[purged]",
        author_github_login: "[purged]",
        lifecycle_state: "purged",
      })
    );
  });
});
