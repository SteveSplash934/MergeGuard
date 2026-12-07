import { z } from "zod";

export const RISK_CATEGORIES = [
  "breaking_api",
  "unsafe_db_migration",
  "env_config_drift",
  "auth_regression",
  "security_vulnerability",
  "dependency_runtime",
] as const;

export const RISK_SEVERITIES = ["Low", "Medium", "High", "Critical"] as const;

export const RISK_RANK: Record<(typeof RISK_SEVERITIES)[number], number> = {
  Low: 1,
  Medium: 2,
  High: 3,
  Critical: 4,
};

export const findingSchema = z.object({
  category: z.enum(RISK_CATEGORIES),
  severity: z.enum(RISK_SEVERITIES),
  file_path: z.string().min(1),
  start_line: z.number().int().positive(),
  end_line: z.number().int().positive(),
  uncertain: z.boolean(),
  explanation: z.string().min(1).max(1500),
  recommended_action: z.string().min(1).max(1000),
});

/** Versioned Bedrock output schema (ADR-006, ADR-017, ADR-019, ADR-028). */
export const reportPayloadV1Schema = z.object({
  schema_version: z.literal("v1").default("v1"),
  overall_risk: z.enum(RISK_SEVERITIES),
  plain_english_summary: z.string().min(1).max(3000),
  findings: z.array(findingSchema),
  recommended_actions: z.array(z.string().min(1).max(800)),
  stakeholder_release_notes: z.string().min(1).max(4000),
});

export type ReportFinding = z.infer<typeof findingSchema>;
export type ReportPayloadV1 = z.infer<typeof reportPayloadV1Schema>;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

/** Detect prohibited raw code fences/excerpts in generated report fields (ADR-017, ADR-028). */
export function containsRawCodeExcerpt(payload: ReportPayloadV1): boolean {
  const texts = [
    payload.plain_english_summary,
    payload.stakeholder_release_notes,
    ...payload.recommended_actions,
    ...payload.findings.flatMap((f) => [f.explanation, f.recommended_action]),
  ];
  return texts.some((t) => t.includes("```"));
}

/** Verify every finding references a valid diff file path and overlapping line range (ADR-028). */
export function validateFindingsAgainstDiff(
  payload: ReportPayloadV1,
  validDiffLocations: Map<string, Array<[number, number]>>
): boolean {
  for (const f of payload.findings) {
    if (f.end_line < f.start_line) return false;
    const ranges = validDiffLocations.get(f.file_path);
    if (!ranges) return false;
    const overlaps = ranges.some(
      ([rStart, rEnd]) => f.start_line <= rEnd + 5 && f.end_line >= Math.max(1, rStart - 5)
    );
    if (!overlaps) return false;
  }
  return true;
}
