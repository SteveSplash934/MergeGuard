import { getServerEnv } from "@/lib/env";

export interface PartialMetadata {
  analyzed_count: number;
  skipped_count: number;
  skipped_paths: string[];
  reason?: string;
}

export interface DiffFileEntry {
  path: string;
  patch: string;
  priority: number;
  lineRanges: Array<[number, number]>;
}

export interface FilteredDiffResult {
  filteredDiff: string;
  validDiffLocations: Map<string, Array<[number, number]>>;
  isPartial: boolean;
  partialMetadata: PartialMetadata | null;
}

const LOCKFILE_OR_ARTIFACT_PATTERNS: RegExp[] = [
  /(^|\/)package-lock\.json$/i,
  /(^|\/)pnpm-lock\.yaml$/i,
  /(^|\/)yarn\.lock$/i,
  /(^|\/)bun\.lockb?$/i,
  /(^|\/)Gemfile\.lock$/i,
  /(^|\/)poetry\.lock$/i,
  /(^|\/)Cargo\.lock$/i,
  /(^|\/)go\.sum$/i,
  /(^|\/)(dist|build|\.next|coverage|out)\//i,
  /\.min\.(js|css)$/i,
  /\.map$/i,
];

export function isLowSignalDiffPath(filePath: string): boolean {
  return LOCKFILE_OR_ARTIFACT_PATTERNS.some((re) => re.test(filePath));
}

export function scoreDiffPriority(filePath: string): number {
  const lower = filePath.toLowerCase();
  if (/(migration|schema|\.sql$|prisma\/|supabase\/)/.test(lower)) return 100;
  if (/(auth|security|permission|rls|middleware|route\.ts|iam|sst\.config|\.env)/.test(lower)) {
    return 85;
  }
  if (/\.(ts|tsx|js|jsx|py|go|rs|java|rb|cs)$/.test(lower) && !/(\.test\.|\.spec\.|__tests__)/.test(lower)) {
    return 60;
  }
  if (/(\.json|\.ya?ml|\.toml|dockerfile|package\.json)/.test(lower)) return 45;
  return 20;
}

/** Parse hunk headers (`@@ -a,b +c,d @@`) from a unified diff patch into 1-based line ranges. */
export function extractHunkLineRanges(patch: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const hunkRegex = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm;
  let match: RegExpExecArray | null;
  while ((match = hunkRegex.exec(patch)) !== null) {
    const start = Number(match[1]);
    const count = match[2] !== undefined ? Number(match[2]) : 1;
    const end = count > 0 ? start + count - 1 : start;
    ranges.push([start, end]);
  }
  if (ranges.length === 0) {
    ranges.push([1, 1]);
  }
  return ranges;
}

/** Estimate token count conservatively (~4 chars/token) for budget enforcement (ADR-029). */
export function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

/**
 * Filter PR diff files transiently in memory (ADR-010, ADR-028, ADR-029).
 * Strips lockfiles/build artifacts, prioritizes critical files, enforces byte/token budgets,
 * and produces partial_metadata when any files are omitted.
 */
export function filterAndBudgetDiff(
  files: Array<{ filename: string; patch?: string | null }>,
  budgets?: { maxDiffBytes?: number; maxInputTokens?: number }
): FilteredDiffResult {
  const env = getServerEnv();
  const maxDiffBytes = budgets?.maxDiffBytes ?? env.MAX_DIFF_BYTES;
  const maxInputTokens = budgets?.maxInputTokens ?? env.MAX_INPUT_TOKENS_PER_PR;

  const skippedPaths: string[] = [];
  const candidates: DiffFileEntry[] = [];

  for (const file of files) {
    if (isLowSignalDiffPath(file.filename)) {
      skippedPaths.push(file.filename);
      continue;
    }
    const patch = file.patch ?? "";
    if (!patch) {
      skippedPaths.push(file.filename);
      continue;
    }
    candidates.push({
      path: file.filename,
      patch,
      priority: scoreDiffPriority(file.filename),
      lineRanges: extractHunkLineRanges(patch),
    });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.path.localeCompare(b.path));

  const includedChunks: string[] = [];
  const validDiffLocations = new Map<string, Array<[number, number]>>();
  let usedBytes = 0;
  let usedTokens = 0;
  let analyzedCount = 0;

  for (const entry of candidates) {
    const block = `--- FILE: ${entry.path} ---\n${entry.patch}\n`;
    const blockBytes = Buffer.byteLength(block, "utf8");
    const blockTokens = estimateTokens(block);

    if (usedBytes + blockBytes <= maxDiffBytes && usedTokens + blockTokens <= maxInputTokens) {
      includedChunks.push(block);
      validDiffLocations.set(entry.path, entry.lineRanges);
      usedBytes += blockBytes;
      usedTokens += blockTokens;
      analyzedCount += 1;
    } else {
      skippedPaths.push(entry.path);
    }
  }

  const isPartial = skippedPaths.length > 0;
  return {
    filteredDiff: includedChunks.join("\n"),
    validDiffLocations,
    isPartial,
    partialMetadata: isPartial
      ? {
          analyzed_count: analyzedCount,
          skipped_count: skippedPaths.length,
          skipped_paths: skippedPaths.slice(0, 100),
          reason:
            usedBytes >= maxDiffBytes || usedTokens >= maxInputTokens
              ? "budget_or_artifact_filter"
              : "artifact_filter",
        }
      : null,
  };
}
