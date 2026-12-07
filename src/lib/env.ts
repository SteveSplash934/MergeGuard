import { z } from "zod";

const serverEnvSchema = z.object({
  APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  BETTER_AUTH_SECRET: z.string().min(16).default("local-dev-secret-change-me-32chars"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  ENCRYPTION_KEY: z.string().min(32).optional(),
  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@127.0.0.1:54322/postgres"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().default("http://127.0.0.1:54321"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).default("local-anon-key"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).default("local-service-role-key"),
  GITHUB_APP_ID: z.string().default(""),
  GITHUB_APP_SLUG: z.string().default("mergeguard"),
  GITHUB_APP_PRIVATE_KEY: z.string().default(""),
  GITHUB_APP_CLIENT_ID: z.string().default(""),
  GITHUB_APP_CLIENT_SECRET: z.string().default(""),
  GITHUB_WEBHOOK_SECRET: z.string().default(""),
  AWS_REGION: z.string().default("us-east-1"),
  BEDROCK_MODEL_ID: z.string().default("global.anthropic.claude-haiku-5-5"),
  BEDROCK_FALLBACK_MODEL_ID: z.string().optional(),
  PROMPT_SCHEMA_VERSION: z.string().default("v1"),
  OPERATOR_ALERT_EMAIL: z.string().email().optional().or(z.literal("")),
  ANALYSIS_QUEUE_URL: z.string().default(""),
  EMAIL_QUEUE_URL: z.string().default(""),
  CIRCUIT_BREAKER_TABLE_NAME: z.string().default("mergeguard-circuit-breaker"),
  MAX_DIFF_BYTES: z.coerce.number().int().positive().default(262144),
  MAX_INPUT_TOKENS_PER_PR: z.coerce.number().int().positive().default(60000),
  MAX_ANALYSES_PER_REPO_DAY: z.coerce.number().int().positive().default(25),
  MAX_RERUNS_PER_PR: z.coerce.number().int().positive().default(2),
  RERUN_COOLDOWN_MINUTES: z.coerce.number().int().positive().default(15),
  MAX_RERUNS_PER_USER_DAY: z.coerce.number().int().positive().default(5),
  REPORT_ACTIVE_DAYS: z.coerce.number().int().positive().default(30),
  REPORT_ARCHIVE_DAYS: z.coerce.number().int().positive().default(90),
  REPORT_PURGE_INACTIVE_DAYS: z.coerce.number().int().positive().default(90),
  PERMISSION_SYNC_INTERVAL_HOURS: z.coerce.number().int().positive().default(6),
  AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(365),
  RESEND_API_KEY: z.string().default(""),
  RESEND_FROM_EMAIL: z.string().default("MergeGuard <notifications@mergeguard.dev>"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedServerEnv: ServerEnv | null = null;

/** Parse and cache server-only environment configuration with PED defaults. */
export function getServerEnv(): ServerEnv {
  if (cachedServerEnv) return cachedServerEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`
    );
  }
  cachedServerEnv = parsed.data;
  return cachedServerEnv;
}

/** Reset cached env (for unit tests that mutate process.env). */
export function resetServerEnvCache(): void {
  cachedServerEnv = null;
}

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().default("http://127.0.0.1:54321"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).default("local-anon-key"),
});

/** Public environment values safe for browser bundles (never includes service_role). */
export function getPublicEnv() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    return {
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-anon-key",
    };
  }
  return parsed.data;
}
