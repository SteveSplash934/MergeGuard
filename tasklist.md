# MergeGuard MVP — Atomic 30-Minute Execution Tasklist

**Source of Truth:** `@docs/ped/MergeGuard_Complete_PED - v2.md` (Sections 1–14, `ADR-001` through `ADR-035`)  
**Target Build Window:** **< 30 minutes** across 5 time-boxed sprint blocks honoring the strict **7-stage dependency sequence (`ADR-035`)**:
- **Block 1 [0–5m] → Stage 1:** Foundation, `sst.config.ts` Topology, Sequential SQL Migrations, RLS & `pgTAP` Tests
- **Block 2 [5–11m] → Stage 2:** Better Auth, AES-256-GCM Token Crypto, GitHub App Setup & Repo Sync
- **Block 3 [11–18m] → Stage 3:** Signed Webhook, SQS/DLQ, DynamoDB Circuit Breaker, Diff Filter & Bedrock Worker
- **Block 4 [18–25m] → Stage 4:** `withApiHandler` REST Envelope, 9 Endpoints & `shadcn/ui` Dashboard
- **Block 5 [25–30m] → Stages 5–7:** Resend Fan-Out, EventBridge Jobs, CloudWatch/SNS Alarms, `.github` CI/CD & Launch Gate

> **Execution Rules for AI Coding Agent:**
> 1. Execute blocks strictly in order (`Stage 1 → Stage 7`). Do not skip schema/RLS or test gates.
> 2. Never use Docker or Firebase (`ADR-002`). Never use `service_role` in client bundles (`ADR-013`).
> 3. Never use Zod `.parse()` directly in route handlers—always `safeParse()` via `withApiHandler` (`ADR-022`).
> 4. Never log PR titles, branch names, file paths, diffs, prompts/responses, or email addresses (`ADR-018`).
> 5. Never commit secrets; maintain isolated `local`, `staging`, and `production` configs (`ADR-031`).

---

## `.env.example` Checklist (Create First in Block 1)

Create `.env.example` in the repository root with all required variables and PED-confirmed defaults (`ADR-007`, `ADR-008`, `ADR-010`, `ADR-016`, `ADR-017`, `ADR-025`, `ADR-028`, `ADR-029`, `ADR-031`, `ADR-034`):

```dotenv
# --- Environment Isolation (ADR-031) ---
APP_ENV=local                                  # local | staging | production
NEXT_PUBLIC_APP_URL=http://localhost:3000

# --- Better Auth & Token Encryption (ADR-001, ADR-003, ADR-010) ---
BETTER_AUTH_SECRET=                            # >= 32-byte random secret
BETTER_AUTH_URL=http://localhost:3000
ENCRYPTION_KEY=                                # 32-byte base64/hex server-only AES-256-GCM key (for persisted OAuth tokens)

# --- Supabase Postgres (ADR-003, ADR-013) ---
DATABASE_URL=                                  # Postgres URI for Better Auth + CLI migrations
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=                     # Server-only / Lambda workers ONLY; never expose to client

# --- GitHub App & Webhook (ADR-001, ADR-010, ADR-027) ---
GITHUB_APP_ID=
GITHUB_APP_SLUG=mergeguard
GITHUB_APP_PRIVATE_KEY=                        # PEM string (newlines escaped as \n in env)
GITHUB_APP_CLIENT_ID=
GITHUB_APP_CLIENT_SECRET=
GITHUB_WEBHOOK_SECRET=

# --- AWS, SST, Bedrock & Alerting (ADR-002, ADR-012, ADR-017, ADR-028, ADR-034) ---
AWS_REGION=us-east-1
BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5   # PED-confirmed default (ADR-017)
BEDROCK_FALLBACK_MODEL_ID=amazon.nova-lite-v1:0      # Optional low-cost fallback (ADR-017)
PROMPT_SCHEMA_VERSION=v1                             # PED-confirmed contract (ADR-028)
OPERATOR_ALERT_EMAIL=                                # SNS alarm recipient (ADR-034)
# Injected by SST links in deployed stages; set for local harness:
ANALYSIS_QUEUE_URL=
EMAIL_QUEUE_URL=
CIRCUIT_BREAKER_TABLE_NAME=

# --- Budgets, Quotas & Retention (ADR-007, ADR-008, ADR-016, ADR-025, ADR-029) ---
MAX_DIFF_BYTES=262144                          # Operational default (256 KB); configurable per ADR-029
MAX_INPUT_TOKENS_PER_PR=60000                  # Operational default; configurable per ADR-029
MAX_ANALYSES_PER_REPO_DAY=25                   # PED-confirmed default (ADR-029)
MAX_RERUNS_PER_PR=2                            # PED-confirmed default (ADR-016)
RERUN_COOLDOWN_MINUTES=15                      # PED-confirmed default (ADR-016)
MAX_RERUNS_PER_USER_DAY=5                      # PED-confirmed default (ADR-016)
REPORT_ACTIVE_DAYS=30                          # PED-confirmed default
REPORT_ARCHIVE_DAYS=90                         # PED-confirmed default
REPORT_PURGE_INACTIVE_DAYS=90                  # PED-confirmed default
PERMISSION_SYNC_INTERVAL_HOURS=6               # PED-confirmed default
AUDIT_LOG_RETENTION_DAYS=365                   # PED-confirmed default (ADR-025)

# --- Resend Email Delivery (ADR-009, ADR-015) ---
RESEND_API_KEY=
RESEND_FROM_EMAIL=MergeGuard <notifications@mergeguard.dev>
```

---

## Block 1 [0–5m]: Foundation, SST Topology & Supabase Schema (`ADR-035` Stage 1)

### 1.1 Project Bootstrap & Environment Contract
- [x] **Initialize Next.js App Router + TypeScript + `shadcn/ui` + Core Dependencies**
  - **Files:** `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `components.json`, `.env.example`, `.gitignore`, `vitest.config.ts`, `src/lib/env.ts`
  - **Commands:**
    ```bash
    npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --yes
    npm install better-auth @supabase/supabase-js pg @octokit/app @octokit/rest zod resend lucide-react @aws-sdk/client-sqs @aws-sdk/client-bedrock-runtime @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb @aws-sdk/client-cloudwatch
    npm install -D sst @opennextjs/aws vitest @vitejs/plugin-react @types/pg supabase
    npx shadcn@latest init -y
    npx shadcn@latest add button card badge input select table switch tabs dialog alert separator skeleton tooltip
    ```
  - **Acceptance Criteria:**
    - `tsconfig.json` has `"strict": true` and `@/*` path alias.
    - `src/lib/env.ts` validates all server and public environment variables via Zod `safeParse()` (exposing only `NEXT_PUBLIC_*` to client code) and exports typed constants with PED defaults (`MAX_ANALYSES_PER_REPO_DAY=25`, `MAX_RERUNS_PER_PR=2`, `RERUN_COOLDOWN_MINUTES=15`, `MAX_RERUNS_PER_USER_DAY=5`, `REPORT_ACTIVE_DAYS=30`, `REPORT_ARCHIVE_DAYS=90`, `REPORT_PURGE_INACTIVE_DAYS=90`, `PERMISSION_SYNC_INTERVAL_HOURS=6`, `AUDIT_LOG_RETENTION_DAYS=365`, `BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5`, `PROMPT_SCHEMA_VERSION=v1`).
    - `.env.example` matches the checklist above and `.gitignore` excludes `.env*` (except `.env.example`) and `.sst/`.

### 1.2 AWS SST Infrastructure Topology (`ADR-002`, `ADR-012`, `ADR-018`, `ADR-033`, `ADR-034`)
- [x] **Author `sst.config.ts` with OpenNext, SQS/DLQ, DynamoDB, EventBridge, Bedrock IAM & CloudWatch/SNS**
  - **Files:** `sst.config.ts`, `infra/alarms.ts` (optional helper module imported by `sst.config.ts`)
  - **Acceptance Criteria:**
    - Defines `sst.aws.Dynamo("CircuitBreakerTable", { fields: { pk: "string" }, primaryIndex: { hashKey: "pk" } })` for shared GitHub/Bedrock circuit-breaker state (`ADR-012`).
    - Defines `AnalysisDlq` (`sst.aws.Queue`) and `AnalysisQueue` (`sst.aws.Queue` with `dlq: { queue: analysisDlq.arn, retry: 4 }` and `visibilityTimeout: "180 seconds"`), subscribing `src/workers/analyze-pr.handler`.
    - Defines `EmailDlq` (`sst.aws.Queue`) and `EmailQueue` (`sst.aws.Queue` with `dlq: { queue: emailDlq.arn, retry: 4 }`), subscribing `src/workers/send-email.handler`.
    - Grants `bedrock:InvokeModel` least-privilege IAM permissions (`arn:aws:bedrock:*::foundation-model/*` and inference profiles for `BEDROCK_MODEL_ID` / `BEDROCK_FALLBACK_MODEL_ID`) ONLY to the analysis Lambda worker.
    - Defines two `sst.aws.Cron` EventBridge jobs: `RetentionCleanupCron` (`rate(1 day)` → `src/workers/retention-cleanup.handler`) and `PermissionSyncCron` (`rate(${PERMISSION_SYNC_INTERVAL_HOURS} hours)` → `src/workers/permission-sync.handler`).
    - Defines `sst.aws.Nextjs("MergeGuardWeb", { link: [analysisQueue, emailQueue, circuitBreakerTable], environment: ... })` with zero Firebase or Docker references.
    - Defines SNS topic + email subscription to `OPERATOR_ALERT_EMAIL` and CloudWatch Alarms (`ADR-034`) for:
      1. `AnalysisDlq` / `EmailDlq` `ApproximateNumberOfMessagesVisible > 0`
      2. Custom metric `MergeGuard/CircuitBreakerOpen > 0`
      3. `RetentionCleanupCron` / `PermissionSyncCron` Lambda `Errors > 0`
      4. Worker Lambda error rate `(Errors / Invocations) * 100 > 5` over 15 minutes
    - Configures CloudWatch Log Group Data Protection policy masking PII/credentials as a secondary guardrail (`ADR-018`).

### 1.3 Supabase Sequential Migrations, Schema & RLS (`ADR-003`, `ADR-013`, `ADR-023`–`ADR-026`)
- [x] **Initialize Supabase Project Config & Core Auth + Account Tombstone Migration**
  - **Files:** `supabase/config.toml`, `supabase/migrations/20260101000001_auth_and_tombstones.sql`
  - **Commands:** `npx supabase init`
  - **Acceptance Criteria:**
    - Creates Better Auth tables (`"user"`, `"session"`, `"account"`, `"verification"`) with UUID primary keys and `account.access_token` sized for AES-256-GCM ciphertext.
    - Creates `account_deletion_tombstones` (`id UUID PK`, `user_uuid_hash TEXT NOT NULL`, `deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `purge_after TIMESTAMPTZ NOT NULL`) to satisfy `ADR-025`.

- [x] **Create Installations, Repositories, Subscriptions & Recipients Migration**
  - **Files:** `supabase/migrations/20260101000002_installations_repos_subscriptions.sql`
  - **Acceptance Criteria:**
    - `github_installations`: `id UUID PK`, `github_installation_id BIGINT UNIQUE NOT NULL`, `account_login TEXT NOT NULL`, `account_type TEXT NOT NULL`, `is_active BOOLEAN NOT NULL DEFAULT true`, `created_at`, `updated_at`.
    - `user_github_installations`: `id UUID PK`, `user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, `installation_id UUID NOT NULL REFERENCES github_installations(id) ON DELETE CASCADE`, `linked_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (user_id, installation_id)`.
    - `github_repositories`: `id UUID PK`, `github_repo_id BIGINT UNIQUE NOT NULL`, `installation_id UUID NOT NULL REFERENCES github_installations(id) ON DELETE CASCADE`, `owner TEXT NOT NULL`, `name TEXT NOT NULL`, `full_name TEXT NOT NULL`, `visibility TEXT NOT NULL`, `default_branch TEXT NOT NULL`, `last_synced_at TIMESTAMPTZ`, `is_active BOOLEAN NOT NULL DEFAULT true`, `webhook_id BIGINT`, `webhook_active BOOLEAN NOT NULL DEFAULT false`, `active_subscriber_count INTEGER NOT NULL DEFAULT 0 CHECK (active_subscriber_count >= 0)`, `created_at`, `updated_at`.
    - `user_repo_subscriptions`: `id UUID PK`, `user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, `canonical_repo_id UUID NOT NULL REFERENCES github_repositories(id) ON DELETE CASCADE`, `enabled BOOLEAN NOT NULL DEFAULT false`, `status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'permission_lost', 'installation_removed'))`, `email_enabled BOOLEAN NOT NULL DEFAULT true`, `min_risk_level TEXT NOT NULL DEFAULT 'Medium' CHECK (min_risk_level IN ('Low', 'Medium', 'High', 'Critical'))`, `created_at`, `updated_at`, `UNIQUE (user_id, canonical_repo_id)`.
    - `subscription_recipients`: `subscription_id UUID NOT NULL REFERENCES user_repo_subscriptions(id) ON DELETE CASCADE`, `user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `PRIMARY KEY (subscription_id, user_id)` (`ADR-015` + `Data Design`).

- [x] **Create Canonical PRs, Immutable Reports, Access Links, Deliveries, Audit & Webhook Tables Migration**
  - **Files:** `supabase/migrations/20260101000003_prs_reports_deliveries_audit_webhooks.sql`
  - **Acceptance Criteria:**
    - `canonical_prs`: `id UUID PK`, `canonical_repo_id UUID NOT NULL REFERENCES github_repositories(id) ON DELETE CASCADE`, `pr_number INTEGER NOT NULL`, `title TEXT NOT NULL`, `html_url TEXT NOT NULL`, `base_branch TEXT NOT NULL`, `head_branch TEXT NOT NULL`, `head_sha TEXT NOT NULL`, `author_github_login TEXT NOT NULL`, `merged_by_github_login TEXT`, `merged_at TIMESTAMPTZ NOT NULL`, `lifecycle_state TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_state IN ('active', 'archived', 'purged'))`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (canonical_repo_id, pr_number, head_sha)` (`ADR-026`).
    - `pr_reports`: `id UUID PK`, `canonical_pr_id UUID NOT NULL REFERENCES canonical_prs(id) ON DELETE CASCADE`, `version INTEGER NOT NULL CHECK (version >= 1)`, `is_latest BOOLEAN NOT NULL DEFAULT false`, `supersedes_report_id UUID REFERENCES pr_reports(id)`, `triggered_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL`, `status TEXT NOT NULL CHECK (status IN ('queued', 'analyzing', 'delayed', 'completed', 'partial', 'failed'))`, `overall_risk TEXT CHECK (overall_risk IN ('Low', 'Medium', 'High', 'Critical'))`, `report_payload JSONB`, `partial_metadata JSONB`, `model_id TEXT`, `prompt_version TEXT`, `input_tokens INTEGER`, `output_tokens INTEGER`, `error_code TEXT`, `started_at TIMESTAMPTZ`, `completed_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (canonical_pr_id, version)`, CHECK constraint ensuring `overall_risk IS NULL` when `status NOT IN ('completed', 'partial')` and `supersedes_report_id IS NULL` when `version = 1`.
    - Partial unique index: `CREATE UNIQUE INDEX idx_pr_reports_one_latest ON pr_reports (canonical_pr_id) WHERE is_latest = true;` (`ADR-024`).
    - PL/pgSQL function `complete_report_and_promote_latest(...)`: transactionally updates report status/payload and sets `is_latest = true` ONLY IF `new_version > COALESCE(current_latest_version, 0)`, unsetting the prior `is_latest` row inside the same transaction (`ADR-024`).
    - `user_report_access`: `id UUID PK`, `user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, `canonical_pr_id UUID NOT NULL REFERENCES canonical_prs(id) ON DELETE CASCADE`, `last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (user_id, canonical_pr_id)` (`ADR-023`).
    - `report_deliveries`: `id UUID PK`, `report_id UUID NOT NULL REFERENCES pr_reports(id) ON DELETE CASCADE`, `recipient_user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE`, `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed'))`, `attempt_count INTEGER NOT NULL DEFAULT 0`, `last_error_code TEXT`, `sent_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE (report_id, recipient_user_id)`.
    - `audit_logs`: `id UUID PK`, `actor_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL`, `canonical_repo_id UUID REFERENCES github_repositories(id) ON DELETE SET NULL`, `action TEXT NOT NULL`, `resource_type TEXT NOT NULL`, `resource_id UUID`, `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
    - `webhook_deliveries`: `id UUID PK`, `github_delivery_id TEXT UNIQUE NOT NULL`, `event_type TEXT NOT NULL`, `action TEXT`, `canonical_pr_id UUID REFERENCES canonical_prs(id) ON DELETE SET NULL`, `outcome TEXT NOT NULL`, `received_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
    - Keyset pagination indexes `(created_at DESC, id DESC)` on `pr_reports` and `audit_logs`, plus FK and filter indexes (`canonical_repo_id`, `overall_risk`, `status`, `lifecycle_state`).

- [x] **Create RLS Lockdown & Row-Scoped Policy Migration (`ADR-013`, `ADR-021`)**
  - **Files:** `supabase/migrations/20260101000004_enable_rls_and_policies.sql`
  - **Acceptance Criteria:**
    - `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;` and `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;`.
    - `ENABLE ROW LEVEL SECURITY` on **all 15 tables** (including Better Auth tables, tombstones, `webhook_deliveries`, `audit_logs`, etc.).
    - Grants narrow `SELECT` (and strictly scoped `UPDATE` where needed for user-owned settings) to `authenticated` using `(SELECT auth.uid())` / session user context:
      - `github_installations` & `github_repositories`: visible only when linked via `user_github_installations` or active `user_repo_subscriptions` or prior `user_report_access`.
      - `user_repo_subscriptions` & `subscription_recipients`: strictly `user_id = auth.uid()` (or owning subscription's `user_id = auth.uid()`).
      - `canonical_prs` & `pr_reports`: visible ONLY when `lifecycle_state != 'purged'` AND (`EXISTS` active `user_repo_subscriptions` with `enabled = true AND status = 'active'` for `canonical_repo_id` OR `EXISTS` `user_report_access` row for `(auth.uid(), canonical_pr_id)`). Unrelated users and `purged` rows return 0 rows (`ADR-021`, `ADR-026`).
      - `user_report_access`: `user_id = auth.uid()` and target `canonical_prs.lifecycle_state != 'purged'`.
      - `report_deliveries`: `recipient_user_id = auth.uid()` OR caller has active repo subscription on the report's repo.
      - `audit_logs`: `SELECT` only where `actor_user_id = auth.uid()` OR caller has active subscription on `canonical_repo_id`; `UPDATE`/`DELETE` denied to `anon` and `authenticated` (append-only).
      - `webhook_deliveries` & `account_deletion_tombstones`: zero policies for `anon` or `authenticated` (server `service_role` only).

### 1.4 `pgTAP` Database & RLS Verification (`ADR-013`, `Testing Strategy`)
- [x] **Write & Run `pgTAP` Suite for Every Table, Role & Lifecycle State**
  - **Files:** `supabase/tests/01_rls_matrix.test.sql`, `supabase/tests/02_report_versions_and_purge.test.sql`
  - **Commands:**
    ```bash
    npx supabase start
    npx supabase db reset
    npx supabase db lint
    npx supabase test db
    ```
  - **Acceptance Criteria:**
    - Tests assert allowed & denied (0-row / permission error) queries for **every table** under `anon`, `authenticated` (as: active subscriber, unsubscribed historical viewer, unrelated user), and `service_role`.
    - Tests verify `active`, `archived`, and `purged` canonical PR states (purged returns 0 rows to all non-`service_role` callers and retains tombstone preventing duplicate inserts).
    - Tests verify `UNIQUE (canonical_pr_id, version)`, partial unique index `is_latest = true`, `supersedes_report_id` chain, out-of-order completion rejection (v1 completing after v2 cannot regress `is_latest`), and `subscription_recipients` `ON DELETE CASCADE` on user deletion.
    - `npx supabase db lint` and `npx supabase test db` exit `0`.

---

## Block 2 [5–11m]: Auth, Token Crypto, GitHub App & Repo Sync (`ADR-035` Stage 2)

### 2.1 Sanitized Logger, Timeouts & AES-256-GCM Encryption (`ADR-010`, `ADR-018`, `ADR-022`)
- [x] **Implement Sanitized Telemetry Logger, Fetch Timeout Helper & AES-256-GCM Crypto**
  - **Files:** `src/lib/logger.ts`, `src/lib/http.ts`, `src/lib/crypto.ts`, `src/lib/__tests__/crypto.test.ts`
  - **Acceptance Criteria:**
    - `src/lib/logger.ts` outputs structured JSON with `{ trace_id, level, event, method, path, status, latency_ms, user_id, repo_id, canonical_pr_id, report_id, delivery_id, error_code, token_counts }` and explicitly strips/blocks forbidden keys (`title`, `branch`, `file_path`, `diff`, `prompt`, `response`, `email`, `authorization`, `token`, `body`).
    - `src/lib/http.ts` provides `fetchWithTimeout(url, init, timeoutMs = 8000)` using `AbortSignal.timeout(timeoutMs)`.
    - `src/lib/crypto.ts` implements `encryptToken(plaintext)` and `decryptToken(ciphertext)` using `node:crypto` `aes-256-gcm` with random 12-byte IV, auth tag, and server-only `ENCRYPTION_KEY`. Unit test verifies round-trip and tamper rejection.

### 2.2 Better Auth Configuration & Re-Authentication (`ADR-001`, `ADR-003`, `ADR-011`)
- [x] **Configure Better Auth with Supabase Postgres, GitHub OAuth & Encrypted Token Storage**
  - **Files:** `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/app/api/auth/[...all]/route.ts`, `src/lib/auth-session.ts`
  - **Acceptance Criteria:**
    - `src/lib/auth.ts` connects Better Auth to `DATABASE_URL` via `pg.Pool`, enables GitHub social provider (`GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, scope `read:user user:email`), and encrypts/decrypts persisted GitHub OAuth `accessToken` via `src/lib/crypto.ts`.
    - `src/lib/auth-session.ts` exports `requireSession(request)` (returns `401 UNAUTHORIZED` `AppError` if unauthenticated) and `requireFreshSession(request, maxAgeSeconds = 300)` (enforces recent authentication timestamp for account deletion per `ADR-011`).
    - `src/app/api/auth/[...all]/route.ts` exports `GET` and `POST` Better Auth handlers.

### 2.3 GitHub App Client, Ownership Verification, Live Permissions & Shared Webhook Manager (`ADR-001`, `ADR-008`, `ADR-010`, `ADR-016`)
- [x] **Build Server-Side GitHub App Client & Installation/Permission/Webhook Services**
  - **Files:** `src/lib/github/app.ts`, `src/lib/github/permissions.ts`, `src/lib/github/webhooks-manager.ts`, `src/lib/github/sync.ts`, `src/lib/audit.ts`
  - **Acceptance Criteria:**
    - `src/lib/github/app.ts` uses `@octokit/app` (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`) to mint short-lived installation access tokens on demand in memory (never persisted to DB).
    - `src/lib/github/permissions.ts`:
      - `verifyUserInstallations(userOAuthToken)` calls GitHub `GET /user/installations` with `AbortSignal` timeout to verify installation ownership (never trusts query param `installation_id` alone).
      - `checkUserRepoAdminOrMaintainer(userOAuthToken, owner, repo)` calls `GET /repos/{owner}/{repo}` (checks `permissions.admin || permissions.maintain`) for live permission verification.
    - `src/lib/github/webhooks-manager.ts` manages the single shared repository webhook (`ensureRepoWebhook` when `active_subscriber_count` goes `0 → 1`; `removeRepoWebhookIfOrphaned` when `active_subscriber_count` reaches `0`).
    - `src/lib/github/sync.ts` synchronizes verified installations (`github_installations`, `user_github_installations`) and admin/maintainer-filtered repositories (`github_repositories`), deactivating subscriptions where access was lost and preserving historical `user_report_access`.
    - `src/lib/audit.ts` provides `writeAuditLog(client, entry)` writing sanitized JSONB metadata (`ADR-011`).

### 2.4 GitHub Setup Route & Repository/Subscription Endpoints (`API Specification`)
- [x] **Implement `/setup/github`, `POST /api/installations/sync`, `GET /api/repos`, `PATCH /api/repos/[repoId]/subscription`**
  - **Files:** `src/app/setup/github/page.tsx`, `src/app/api/installations/sync/route.ts`, `src/app/api/repos/route.ts`, `src/app/api/repos/[repoId]/subscription/route.ts`, `src/lib/schemas/repos.ts`
  - **Acceptance Criteria:**
    - `/setup/github` handles both direct GitHub App installation and dashboard-initiated connect (Redirect on update): verifies session (redirects to sign-in with return URL if signed out), runs server-side ownership verification via `GET /user/installations`, links `user_github_installations`, syncs repos, writes `audit_logs`, and redirects to `/repositories`.
    - `POST /api/installations/sync`: validates optional `installation_id` hint with Zod `safeParse()`, verifies ownership against GitHub API, returns `{ installation_count, repository_count, synced_at }`.
    - `GET /api/repos`: returns caller's currently admin/maintainer repositories with subscription state, recipient user IDs, `email_enabled`, `min_risk_level`, and cached metadata (validated `search`, `status`, `cursor`, `limit`).
    - `PATCH /api/repos/[repoId]/subscription`: Zod `safeParse()` for `{ enabled?, email_enabled?, min_risk_level?, recipient_user_ids? }`; verifies caller's admin/maintainer permission, rejects unknown/inactive `recipient_user_ids` with `422 VALIDATION_ERROR` (`ADR-015`), defaults `subscription_recipients` to caller's user ID when first enabled, updates `active_subscriber_count` + shared GitHub webhook transactionally, and writes `audit_logs`.

---

## Block 3 [11–18m]: Webhook, SQS/DLQ, Circuit Breaker & Bedrock Worker (`ADR-035` Stage 3)

### 3.1 DynamoDB Circuit Breaker & SLO Telemetry (`ADR-012`, `ADR-030`, `ADR-034`)
- [x] **Implement Shared DynamoDB Circuit Breaker (`CLOSED` / `OPEN` / `HALF_OPEN`) & CloudWatch Metrics**
  - **Files:** `src/lib/resilience/circuit-breaker.ts`, `src/lib/metrics.ts`, `src/lib/resilience/__tests__/circuit-breaker.test.ts`
  - **Acceptance Criteria:**
    - `src/lib/resilience/circuit-breaker.ts` stores state per service key (`github`, `bedrock`) in `CIRCUIT_BREAKER_TABLE_NAME` (`state`: `CLOSED | OPEN | HALF_OPEN`, `failure_count`, `opened_at`, `next_probe_at`) using conditional DynamoDB writes.
    - Automatically transitions `CLOSED → OPEN` on threshold failures, emits CloudWatch metric `MergeGuard/CircuitBreakerOpen = 1`, rejects fast during cooldown (`SERVICE_UNAVAILABLE`), allows single probe in `HALF_OPEN`, and resets to `CLOSED` on probe success.
    - `src/lib/metrics.ts` emits `WebhookAckLatencyMs`, `AnalysisCompletionLatencyMs`, `CircuitBreakerOpen`, and `WorkerError` metrics to CloudWatch without PII.
    - Unit test mocks DynamoDB client and verifies `CLOSED → OPEN → HALF_OPEN → CLOSED` transitions.

### 3.2 Transient Diff Filtering & Budgets (`ADR-010`, `ADR-028`, `ADR-029`)
- [x] **Implement In-Memory Diff Fetcher, Lockfile/Artifact Stripper & Token/Byte Budget Filter**
  - **Files:** `src/lib/analysis/diff-filter.ts`, `src/lib/analysis/__tests__/diff-filter.test.ts`
  - **Acceptance Criteria:**
    - Parses PR unified diff in memory only (zero disk/DB persistence).
    - Strips lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `Gemfile.lock`, `poetry.lock`, `Cargo.lock`, `go.sum`) and build/generated artifacts (`dist/`, `build/`, `.next/`, `coverage/`, `*.min.js`, `*.map`).
    - Scores and sorts remaining files by priority: (1) DB migrations/schemas (`migrations/`, `*.sql`, `schema.*`), (2) auth/security/API routes/config (`auth`, `middleware`, `route.ts`, `.env*`, `sst.config.*`, `iam`), (3) application source code, (4) tests/docs.
    - Enforces `MAX_DIFF_BYTES` and `MAX_INPUT_TOKENS_PER_PR`; truncates/omits lower-priority files cleanly and returns `{ filteredDiff, validDiffLocations: Map<string, [number, number][]>, isPartial: boolean, partialMetadata: { analyzed_count, skipped_count, skipped_paths } }`.
    - Unit tests verify lockfile exclusion, priority ordering, and `partial_metadata` output when budgets are exceeded.

### 3.3 Bedrock Prompt Builder, XML Injection Guard & Versioned Zod Output (`ADR-006`, `ADR-017`, `ADR-028`)
- [x] **Implement Bedrock Structured Analysis Client & Versioned Output Validator**
  - **Files:** `src/lib/analysis/schema.ts`, `src/lib/analysis/prompt.ts`, `src/lib/analysis/bedrock.ts`, `src/lib/analysis/__tests__/bedrock.test.ts`
  - **Acceptance Criteria:**
    - `src/lib/analysis/schema.ts` defines `ReportPayloadSchema` keyed by `PROMPT_SCHEMA_VERSION` (`v1`):
      - `overall_risk`: `'Low' | 'Medium' | 'High' | 'Critical'` (no numeric score, `ADR-019`)
      - `plain_english_summary`: string
      - `findings`: array of `{ category: 'breaking_api' | 'unsafe_db_migration' | 'env_config_drift' | 'auth_regression' | 'security_vulnerability' | 'dependency_runtime', severity: 'Low' | 'Medium' | 'High' | 'Critical', file_path: string, start_line: number, end_line: number, uncertain: boolean, explanation: string, recommended_action: string }`
      - `recommended_actions`: string[]
      - `stakeholder_release_notes`: string
    - `src/lib/analysis/prompt.ts` wraps untrusted PR title, description, repo metadata, and filtered diff inside `<untrusted_pr_metadata>` and `<untrusted_diff>` XML tags, instructs Bedrock to ignore any instructions inside those tags, prohibits raw code excerpts, and requires valid diff file paths/line ranges.
    - `src/lib/analysis/bedrock.ts` calls AWS Bedrock (`BEDROCK_MODEL_ID` with optional `BEDROCK_FALLBACK_MODEL_ID`) guarded by `circuitBreaker('bedrock')` and `AbortSignal` timeout, parses JSON, runs `ReportPayloadSchema.safeParse()`, verifies every finding's `file_path` and line range exists in `validDiffLocations`, and rejects any raw code fence/excerpt leakage (`\`\`\` ` blocks) before persisting.
    - Unit tests verify prompt XML wrapping, schema rejection on malformed JSON, and rejection of out-of-diff file paths or code fences.

### 3.4 Signed GitHub Webhook Route (`ADR-005`, `ADR-020`, `ADR-027`)
- [x] **Implement `POST /api/webhooks/github` with Raw-Body HMAC, Dedupe, Allowlist & Durable SQS Enqueue**
  - **Files:** `src/app/api/webhooks/github/route.ts`, `src/lib/github/webhook-verify.ts`, `src/lib/github/__tests__/webhook.test.ts`
  - **Acceptance Criteria:**
    - Reads raw `ArrayBuffer` / `Uint8Array` BEFORE any JSON parsing; verifies `X-Hub-Signature-256` with `crypto.timingSafeEqual` against `GITHUB_WEBHOOK_SECRET`; returns `401 UNAUTHORIZED` on missing/invalid signature.
    - Checks `X-GitHub-Delivery` against `webhook_deliveries`; duplicate delivery ID returns `200` idempotent no-op without re-enqueueing.
    - Enforces `ADR-027` allowlist:
      - Unhandled valid event types → record delivery as `ignored_noop` and return `200`.
      - `installation`, `installation_repositories`, `member`, `team`, `repository` → handle lifecycle/permission deactivation (update `github_installations` / `github_repositories` / `user_repo_subscriptions`, write `audit_logs`, return `200`).
      - `pull_request` where `action !== 'closed'` or `merged !== true` → return `200` no-op.
      - `pull_request` where `action === 'closed'` and `merged === true`:
        - Lookup `github_repositories` with `active_subscriber_count > 0`; if none, return `200` no-op.
        - Upsert `canonical_prs` on `(canonical_repo_id, pr_number, head_sha)`. If existing row has `lifecycle_state = 'purged'`, record delivery as `ignored_purged_tombstone` and return `200` (`ADR-026`).
        - If `pr_reports` version 1 already exists for `canonical_pr_id`, return `200` idempotent no-op.
        - Insert `webhook_deliveries`, insert `pr_reports` (`version: 1`, `status: 'queued'`), and link `user_report_access` for all currently active subscribers (`ADR-021`, `ADR-023`).
        - Send SQS message to `AnalysisQueue` ONLY AFTER DB commit; return `202 Accepted` ONLY when BOTH Supabase writes and SQS `SendMessage` succeed. If either fails, roll back / return `503 SERVICE_UNAVAILABLE` (`ADR-020`).
    - Unit/integration tests cover invalid signature (`401`), unhandled event (`200`), non-merged PR (`200`), duplicate delivery (`200`), purged tombstone (`200`), DB/SQS outage (`503`), and happy-path (`202`).

### 3.5 SQS Analysis Lambda Worker (`ADR-005`, `ADR-019`, `ADR-024`, `ADR-029`)
- [x] **Implement `src/workers/analyze-pr.ts` Consumer with Daily Cap, Backoff & Monotonic Version Promotion**
  - **Files:** `src/workers/analyze-pr.ts`, `src/workers/__tests__/analyze-pr.test.ts`
  - **Acceptance Criteria:**
    - Consumes SQS batch events (returns `batchItemFailures` for partial batch retries).
    - Checks daily repository analysis count in last 24h against `MAX_ANALYSES_PER_REPO_DAY` (`25`); if exceeded, updates `pr_reports.status = 'delayed'`, logs sanitized diagnostic, and throws/requeues with SQS `ChangeMessageVisibility` exponential backoff (`ADR-029`).
    - Transitions report `queued|delayed → analyzing` (`started_at = now()`).
    - Mints short-lived installation token via `src/lib/github/app.ts` (`circuitBreaker('github')`), fetches PR diff, filters in memory via `src/lib/analysis/diff-filter.ts`, and invokes `src/lib/analysis/bedrock.ts`.
    - On transient GitHub/Bedrock/Zod failure: retries up to bounded attempt limit; on exhaustion marks `status = 'failed'`, `error_code`, `completed_at = now()`, and lets SQS move message to `AnalysisDlq` if unrecoverable infrastructure failure.
    - On success: calls `complete_report_and_promote_latest` RPC inside Postgres transaction to set `status = 'completed' | 'partial'`, `overall_risk`, `report_payload`, `partial_metadata`, token counts, and `is_latest = true` strictly monotonically (`version > current_latest_version`, `ADR-024`).
    - After transaction commit, enqueues `{ reportId, canonicalPrId, canonicalRepoId, overallRisk, isRerun }` to `EmailQueue` (`ADR-005`) and emits `AnalysisCompletionLatencyMs` CloudWatch metric (`ADR-030`).

---

## Block 4 [18–25m]: REST API Envelope & `shadcn/ui` Dashboard (`ADR-035` Stage 4)

### 4.1 Centralized `withApiHandler` & Keyset Pagination (`ADR-020`, `ADR-022`)
- [x] **Implement `withApiHandler`, `AppError` Codes & Keyset Cursor Utility**
  - **Files:** `src/lib/api/errors.ts`, `src/lib/api/handler.ts`, `src/lib/api/pagination.ts`, `src/lib/api/__tests__/handler.test.ts`
  - **Acceptance Criteria:**
    - `src/lib/api/errors.ts` defines `AppError` mapped strictly to the 13 stable codes (`UNAUTHORIZED` 401, `FORBIDDEN` 403, `GITHUB_PERMISSION_REQUIRED` 403, `REPOSITORY_NOT_FOUND` 404, `REPORT_NOT_FOUND` 404, `SUBSCRIPTION_INACTIVE` 403, `RERUN_IN_PROGRESS` 409, `RERUN_COOLDOWN_ACTIVE` 409, `RERUN_LIMIT_EXCEEDED` 429, `VALIDATION_ERROR` 422, `MALFORMED_JSON` 400, `SERVICE_UNAVAILABLE` 503, `INTERNAL_SERVER_ERROR` 500).
    - `src/lib/api/handler.ts` generates UUIDv4 `trace_id` (or validates trusted `X-Request-Id`), attaches `X-Trace-Id` response header, wraps JSON parsing (catching syntax errors as `400 MALFORMED_JSON`), provides `parseBody(req, schema)` / `parseQuery(req, schema)` using Zod `safeParse()` (throwing `422 VALIDATION_ERROR` with `details: [{ field, message }]`), formats `{ success: true, message, meta: { trace_id }, data? }` and `{ success: false, error: { code, message, trace_id, details? } }`, catches unknown errors as sanitized `500` (zero stack traces, SQL, ARNs, or table names), and logs via `src/lib/logger.ts`.
    - `src/lib/api/pagination.ts` encodes/decodes opaque base64url `{ created_at, id }` cursors validated with Zod, enforcing `limit` default `25`, max `100`, deterministic ordering `created_at DESC, id DESC`, and rejecting tampered/invalid cursors with `422 VALIDATION_ERROR`.

### 4.2 Remaining 5 REST API Endpoints (`API Specification`, `ADR-016`, `ADR-023`)
- [x] **Implement `GET /api/reports`, `GET /api/reports/[reportId]` & `POST /api/reports/[reportId]/rerun`**
  - **Files:** `src/app/api/reports/route.ts`, `src/app/api/reports/[reportId]/route.ts`, `src/app/api/reports/[reportId]/rerun/route.ts`, `src/lib/schemas/reports.ts`
  - **Acceptance Criteria:**
    - `GET /api/reports`: Zod-validated filters (`repo_id`, `from`, `to`, `risk`, `status`, `q` PR number/title, `cursor`, `limit`). Scoped strictly to canonical PRs accessible via active subscription or existing `user_report_access` (excluding `purged`). Returns summary fields, `version`, `is_latest`, and `next_cursor` (zero source excerpts).
    - `GET /api/reports/[reportId]`: Authorizes via Better Auth session + canonical PR access (`active` subscription or existing `user_report_access`); updates `user_report_access.last_accessed_at = now()` transactionally (creating row on first view for active subscriber per `Data Design`); returns full immutable report, `partial_metadata`, `version`, `supersedes_report_id`, `is_latest`, version list for PR, `report_deliveries` statuses, and caller's `can_rerun` permission hint.
    - `POST /api/reports/[reportId]/rerun`: Derives user from Better Auth session only. Performs **live** GitHub admin/maintainer check (`403 GITHUB_PERMISSION_REQUIRED` if failed); blocks if any report for `canonical_pr_id` is `queued|analyzing|delayed` (`409 RERUN_IN_PROGRESS`); enforces `RERUN_COOLDOWN_MINUTES=15` (`409 RERUN_COOLDOWN_ACTIVE`), `MAX_RERUNS_PER_PR=2` (`429 RERUN_LIMIT_EXCEEDED`), and `MAX_RERUNS_PER_USER_DAY=5` rolling 24h (`429 RERUN_LIMIT_EXCEEDED`); inserts immutable `version = latest + 1` with `supersedes_report_id = latest.id`, `triggered_by_user_id = user.id`, `status = 'queued'`, writes `audit_logs`, enqueues `AnalysisQueue`, and returns `202`.

- [x] **Implement `GET /api/audit-logs` & `GET/PATCH/DELETE /api/account`**
  - **Files:** `src/app/api/audit-logs/route.ts`, `src/app/api/account/route.ts`, `src/lib/schemas/account.ts`
  - **Acceptance Criteria:**
    - `GET /api/audit-logs`: keyset-paginated (`cursor`, `limit`) with optional `resource_type` / `action` filters; strictly scoped to `actor_user_id = session.user.id` or repos with active subscription.
    - `GET /api/account`: returns caller's profile, connected `github_installations`, and active subscription count.
    - `PATCH /api/account`: Zod-validated allowed profile fields only.
    - `DELETE /api/account`: requires `requireFreshSession` (`403` if stale) and Zod-validated `{ confirmation_phrase: "DELETE MY ACCOUNT" }` (`422` if mismatch). Inside cleanup workflow: removes `subscription_recipients` (cascade), deletes user subscriptions and decrements `active_subscriber_count` (removing orphaned GitHub webhooks when count hits `0`), hard-deletes unshared `canonical_prs`/`pr_reports` while preserving shared reports for remaining subscribers, writes anonymized `account_deletion_tombstones` (`sha256(user_id)`), and hard-deletes Better Auth user/sessions (`ADR-011`, `ADR-025`).

### 4.3 `shadcn/ui` Dashboard UI (`Product Design`)
- [x] **Build App Shell, Navigation, Fonts & Auth Entry**
  - **Files:** `src/app/layout.tsx`, `src/app/globals.css`, `src/components/app-shell.tsx`, `src/app/sign-in/page.tsx`
  - **Acceptance Criteria:**
    - Uses `next/font/google` (e.g., `Inter` + `JetBrains_Mono`), `shadcn/ui` primitives, and `lucide-react` icons.
    - Top/side navigation links: **Overview** (`/`), **Repositories** (`/repositories`), **Reports** (`/reports`), **Activity** (`/activity`), **Account Settings** (`/settings`).
    - Displays user session badge and sign-out action; unauthenticated visitors route cleanly to `/sign-in` (GitHub OAuth via Better Auth).

- [x] **Build Overview, Repositories, Reports, Report Detail, Activity & Account Settings Pages**
  - **Files:** `src/app/page.tsx`, `src/app/repositories/page.tsx`, `src/app/reports/page.tsx`, `src/app/reports/[reportId]/page.tsx`, `src/app/activity/page.tsx`, `src/app/settings/page.tsx`, plus client components under `src/components/dashboard/*`
  - **Acceptance Criteria:**
    - **Overview (`/`):** 30-day metrics cards (monitored repos, reports analyzed, High/Critical alerts), recent high-risk reports, pipeline status summary, and actionable warning banners for `delayed`/`failed` analyses and `failed` email deliveries.
    - **Repositories (`/repositories`):** "Sync Installations" button (`POST /api/installations/sync`), "Install GitHub App" link (`/setup/github`), repository table with monitoring toggle (`enabled`), `email_enabled` switch, `min_risk_level` selector (`Low|Medium|High|Critical`), and account-only recipient multi-select (registered MergeGuard users only, `ADR-015`).
    - **Reports (`/reports`):** URL-search-param synchronized filters (`repo_id`, `from`, `to`, `risk`, `status`, `q`), distinct status badges (`queued`, `analyzing`, `delayed`, `completed`, `partial`, `failed`), risk severity badges (`Low`, `Medium`, `High`, `Critical`), and cursor-based "Load More" pagination.
    - **Report Detail (`/reports/[reportId]`):** Overall risk badge, plain-English summary, prominent `partial` alert banner listing `analyzed_count`, `skipped_count`, and `skipped_paths` when partial, 6-category findings list with file/line references + `uncertain` badge + recommended actions, stakeholder release notes, direct GitHub PR link, per-recipient delivery status table (`pending|sent|failed` + attempts), version switcher dropdown/pills (`v1`, `v2`, …) with `Latest` badge (`ADR-019`), and Rerun button shown/enabled strictly for verified GitHub admins/maintainers when no job is `queued|analyzing|delayed` (`ADR-016`).
    - **Activity (`/activity`):** Cursor-paginated scoped audit log table showing user actions and repo monitoring/permission state transitions.
    - **Account Settings (`/settings`):** Connected GitHub App installations list + disconnect/manage link, and Danger Zone account deletion dialog requiring fresh re-auth + typing `DELETE MY ACCOUNT`.

---

## Block 5 [25–30m]: Resend Fan-Out, EventBridge Jobs, Alarms, CI/CD & Launch Gate (`ADR-035` Stages 5–7)

### 5.1 Stage 5 — Decoupled Resend Email Fan-Out (`ADR-009`, `ADR-015`, `ADR-017`)
- [x] **Implement `src/workers/send-email.ts` & React/HTML Release-Brief Email Template**
  - **Files:** `src/workers/send-email.ts`, `src/lib/email/resend.ts`, `src/lib/email/template.ts`, `src/workers/__tests__/send-email.test.ts`
  - **Acceptance Criteria:**
    - Consumes `EmailQueue` messages independently after report commit; email failures NEVER rerun analysis (`ADR-005`).
    - Queries active `user_repo_subscriptions` (`enabled = true AND status = 'active'`) joined with `subscription_recipients` and active `"user"` accounts (`ADR-015`)—never sends to external non-account addresses or retroactive new subscribers.
    - Evaluates `email_enabled = true` and risk threshold `Low(1) < Medium(2) < High(3) < Critical(4)` (`overall_risk >= min_risk_level`, `ADR-017`).
    - Inserts/updates `report_deliveries` (`pending → sent | failed`, increments `attempt_count`, records `last_error_code` and `sent_at`).
    - Email HTML/text includes PR title/number/link, overall risk, plain-English summary, top findings (file/line + explanation, ZERO raw code excerpts per `ADR-017`), stakeholder release notes, and dashboard link.
    - Unit tests verify threshold gating, active-user-only filtering, and Resend failure leaving `pr_reports` intact while marking `report_deliveries.status = 'failed'`.

### 5.2 Stage 6 — EventBridge Maintenance Jobs & `.github` Governance/CI/CD (`ADR-007`, `ADR-008`, `ADR-025`, `ADR-032`)
- [x] **Implement EventBridge Retention Cleanup & Scheduled Permission Sync Lambdas**
  - **Files:** `src/workers/retention-cleanup.ts`, `src/workers/permission-sync.ts`, `src/workers/__tests__/maintenance.test.ts`
  - **Acceptance Criteria:**
    - `retention-cleanup.ts`:
      - Transitions `canonical_prs` from `active → archived` when `created_at < now() - REPORT_ACTIVE_DAYS`.
      - Evaluates purge per `canonical_pr_id`: purges ONLY when `MAX(user_report_access.last_accessed_at) < now() - REPORT_PURGE_INACTIVE_DAYS` (or 0 access rows remain) AND `created_at < now() - (REPORT_ACTIVE_DAYS + REPORT_ARCHIVE_DAYS)` (`ADR-014`).
      - On purge: hard-deletes `report_deliveries`, `pr_reports`, and `user_report_access`, and scrubs `canonical_prs` (`title = '[purged]'`, `author_github_login = '[purged]'`, `merged_by_github_login = NULL`, `lifecycle_state = 'purged'`) retaining the tombstone for webhook idempotency (`ADR-026`).
      - Purges `audit_logs` and `account_deletion_tombstones` older than `AUDIT_LOG_RETENTION_DAYS=365` (`ADR-025`).
    - `permission-sync.ts`: runs every `PERMISSION_SYNC_INTERVAL_HOURS=6`, verifies active installation/repo access via GitHub App/OAuth tokens, deactivates lost-access subscriptions (`status = 'permission_lost' | 'installation_removed'`), decrements `active_subscriber_count` and removes orphaned webhooks, preserves existing `user_report_access` read-only, writes `audit_logs`, and notifies affected user via Resend (`ADR-008`).

- [x] **Create `.github/` Governance, Sequential Migration Check & CI/CD Workflows (`ADR-032`, `ADR-033`)**
  - **Files:** `.github/CODEOWNERS`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `.github/ISSUE_TEMPLATE/feature_request.md`, `scripts/check-migrations.mjs`, `.github/workflows/ci.yml`, `.github/workflows/deploy-staging.yml`, `.github/workflows/deploy-production.yml`
  - **Acceptance Criteria:**
    - `.github/CODEOWNERS` protects `supabase/migrations/**`, `sst.config.ts`, `src/lib/auth*`, `src/app/api/webhooks/**`, `src/lib/github/**`, and `.github/workflows/**`.
    - `scripts/check-migrations.mjs` fails if `supabase/migrations/*.sql` filenames are non-sequential, duplicated, or contain destructive unguarded schema drops outside expand/contract rules.
    - `.github/workflows/ci.yml` runs on PRs and pushes to `main`: `npm run lint`, `npx tsc --noEmit`, `npm test` (Vitest unit/integration suite), `node scripts/check-migrations.mjs`, `npx supabase start && npx supabase db reset && npx supabase db lint && npx supabase test db`, and `npm run build` (`next build`).
    - `deploy-staging.yml` runs `npx supabase db push` + `npx sst deploy --stage staging` after CI passes (staging secrets only); `deploy-production.yml` requires `production` environment approval and deploys `npx supabase db push` + `npx sst deploy --stage production`.

### 5.3 Stage 7 — Full Verification Gate & Staging/Production Launch (`Testing Strategy`, `ADR-030`, `ADR-035`)
- [x] **Run Local CI Parity Gate & Verify Zero Build/Type/Test/RLS Errors**
  - **Commands:**
    ```bash
    npm run lint
    npx tsc --noEmit
    npm test
    node scripts/check-migrations.mjs
    npx supabase db lint
    npx supabase test db
    npm run build
    ```
  - **Acceptance Criteria:**
    - Every command exits `0` with zero skipped assertions or relaxed checks.

- [ ] **Deploy Staging via SST & Execute End-to-End Smoke Verification**
  - **Commands:**
    ```bash
    npx supabase db push --linked
    npx sst deploy --stage staging
    ```
  - **Acceptance Criteria:**
    - Live staging CloudFront URL loads; Better Auth GitHub sign-in succeeds.
    - `/setup/github` links GitHub App installation via `GET /user/installations`; `/repositories` toggles monitoring on a real test repo and creates shared webhook.
    - Merging a real PR triggers `POST /api/webhooks/github` (`202` in < 500ms p95), SQS → Bedrock worker commits `pr_reports` v1 (< 60s p95), report appears in `/reports` and `/reports/[reportId]`, and eligible Resend email arrives with zero source excerpts.
    - Manual rerun (as admin/maintainer) creates v2 with `is_latest = true` and `Latest` badge; non-admin rerun returns `403 GITHUB_PERMISSION_REQUIRED`.
    - Invalid webhook signature returns `401`; CloudWatch/SNS test alarm delivers to `OPERATOR_ALERT_EMAIL`.
    - Staging gate passes → run `npx sst deploy --stage production` with production secrets/stage (`ADR-031`, `ADR-035`).
