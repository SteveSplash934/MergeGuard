import { describe, expect, it } from "vitest";
import { filterAndBudgetDiff } from "@/lib/analysis/diff-filter";

describe("transient diff filtering and budgets", () => {
  it("strips lockfiles and build artifacts and marks partial metadata", () => {
    const res = filterAndBudgetDiff([
      { filename: "package-lock.json", patch: "@@ -1,2 +1,2 @@\n+lock" },
      { filename: "dist/bundle.min.js", patch: "@@ -1,1 +1,1 @@\n+min" },
      {
        filename: "supabase/migrations/0001_init.sql",
        patch: "@@ -1,3 +1,5 @@\n+ALTER TABLE users ADD COLUMN role TEXT;",
      },
      { filename: "README.md", patch: "@@ -1,2 +1,3 @@\n+hello" },
    ]);

    expect(res.filteredDiff).toContain("supabase/migrations/0001_init.sql");
    expect(res.filteredDiff).not.toContain("package-lock.json");
    expect(res.filteredDiff).not.toContain("dist/bundle.min.js");
    expect(res.isPartial).toBe(true);
    expect(res.partialMetadata?.analyzed_count).toBe(2);
    expect(res.partialMetadata?.skipped_count).toBe(2);
    expect(res.partialMetadata?.skipped_paths).toEqual([
      "package-lock.json",
      "dist/bundle.min.js",
    ]);
  });

  it("prioritizes migrations and auth files over docs when byte budget is tight", () => {
    const res = filterAndBudgetDiff(
      [
        { filename: "docs/notes.md", patch: "@@ -1,1 +1,2 @@\n+" + "x".repeat(300) },
        { filename: "supabase/migrations/0002.sql", patch: "@@ -1,1 +1,2 @@\n+DROP TABLE x;" },
      ],
      { maxDiffBytes: 150, maxInputTokens: 1000 }
    );

    expect(res.filteredDiff).toContain("supabase/migrations/0002.sql");
    expect(res.filteredDiff).not.toContain("docs/notes.md");
    expect(res.isPartial).toBe(true);
    expect(res.partialMetadata?.skipped_paths).toContain("docs/notes.md");
  });
});
