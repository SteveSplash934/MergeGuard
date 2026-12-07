import { getServerEnv } from "@/lib/env";

const FORBIDDEN_LOG_KEYS = new Set([
  "title",
  "pr_title",
  "branch",
  "base_branch",
  "head_branch",
  "file_path",
  "file_paths",
  "diff",
  "prompt",
  "response",
  "report_payload",
  "email",
  "recipient_email",
  "authorization",
  "token",
  "access_token",
  "body",
  "raw_body",
]);

export type LogLevel = "info" | "warn" | "error";

export interface SanitizedLogFields {
  trace_id?: string;
  event: string;
  method?: string;
  path?: string;
  status?: number;
  latency_ms?: number;
  user_id?: string;
  repo_id?: string;
  canonical_pr_id?: string;
  report_id?: string;
  delivery_id?: string;
  error_code?: string;
  diagnostic?: string;
  input_tokens?: number;
  output_tokens?: number;
  [key: string]: string | number | boolean | undefined;
}

function sanitizeFields(fields: SanitizedLogFields): Record<string, string | number | boolean> {
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (FORBIDDEN_LOG_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Emit sanitized structured JSON logs (ADR-018).
 * Never emits PII, email addresses, PR titles, branches, file paths, diffs, or model prompts.
 */
export function logEvent(level: LogLevel, fields: SanitizedLogFields): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    app_env: getServerEnv().APP_ENV,
    ...sanitizeFields(fields),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
}
