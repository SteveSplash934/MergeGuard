# MergeGuard

Post-merge GitHub risk watchdog and stakeholder-facing release-brief generator for startup and small/midsize engineering teams.

MergeGuard listens for merged pull requests via a GitHub App webhook, filters diffs transiently in memory, analyzes six high-signal risk categories with Amazon Bedrock, persists immutable versioned reports in Supabase Postgres, and delivers release briefs to eligible registered MergeGuard users via Resend.

---

## Architecture Overview

- **Frontend & REST API:** Next.js 15 App Router, React 19, `shadcn/ui`, `lucide-react`, `next/font/google`, deployed to AWS CloudFront + Lambda via SST / OpenNext (`sst.config.ts`).
- **Authentication:** Better Auth with GitHub OAuth and AES-256-GCM encrypted token storage (`ENCRYPTION_KEY`) in Supabase Postgres.
- **Database & Security:** Supabase Postgres with sequential SQL migrations (`supabase/migrations/*.sql`), Row-Level Security (RLS) across all 15 tables, and automated `pgTAP` verification (`supabase test db`).
- **Async Processing & Resilience:**
  - `POST /api/webhooks/github` verifies raw-body `X-Hub-Signature-256`, deduplicates `X-GitHub-Delivery`, persists queued work, and returns `202` only after both Supabase and SQS succeed (`503` on dependency outage).
  - `AnalysisQueue` + `AnalysisDlq` trigger `src/workers/analyze-pr.ts` (transient in-memory diff budget/prioritization, XML prompt-injection delimiters, versioned Zod Bedrock output validation, zero raw code excerpts persisted, daily repo cap `MAX_ANALYSES_PER_REPO_DAY=25`, monotonic `is_latest` promotion).
  - `EmailQueue` + `EmailDlq` trigger `src/workers/send-email.ts` (decoupled Resend fan-out strictly to active registered `subscription_recipients` matching `email_enabled` and `overall_risk >= min_risk_level`).
  - Shared DynamoDB circuit breaker (`CLOSED` / `OPEN` / `HALF_OPEN`) for GitHub and Bedrock (`CircuitBreakerTable`).
  - EventBridge scheduled Lambdas (`src/workers/retention-cleanup.ts` and `src/workers/permission-sync.ts`).
  - CloudWatch alarms routed via SNS to `OPERATOR_ALERT_EMAIL` + CloudWatch Log Data Protection masking.

---

## Repository Layout

```text
├── @docs/ped/                  # Product & Engineering Documentation (PED & ADR-001..035)
├── .github/
│   ├── CODEOWNERS              # Review ownership for migrations, SST, auth, webhooks, CI
│   ├── ISSUE_TEMPLATE/         # Bug & feature templates
│   ├── pull_request_template.md
│   └── workflows/              # ci.yml, deploy-staging.yml, deploy-production.yml
├── scripts/
│   └── check-migrations.mjs    # Validates sequential YYYYMMDDHHMMSS_*.sql migration order
├── src/
│   ├── app/
│   │   ├── api/                # Next.js App Router Route Handlers (sole v1 REST API)
│   │   ├── activity/           # Scoped Activity / Audit Log page
│   │   ├── reports/            # Searchable Reports list & Report Detail (/reports/[reportId])
│   │   ├── repositories/       # Connected repos, monitoring toggle, account-only recipients
│   │   ├── settings/           # GitHub App installations & re-auth account deletion
│   │   ├── setup/github/       # GitHub App setup callback (GET /user/installations verified)
│   │   ├── sign-in/            # Better Auth GitHub OAuth sign-in
│   │   └── page.tsx            # Overview (30-day metrics & pipeline/delivery alerts)
│   ├── components/             # AppShell, dashboard clients, shadcn/ui primitives
│   ├── lib/
│   │   ├── analysis/           # Transient diff filter, XML prompt builder, Bedrock & Zod v1 schema
│   │   ├── api/                # withApiHandler envelope, AppError codes, keyset cursor pagination
│   │   ├── aws/                # SQS enqueue helpers
│   │   ├── email/              # Resend client & excerpt-free release brief template
│   │   ├── github/             # Octokit App client, live permissions, shared webhook & sync
│   │   ├── resilience/         # DynamoDB circuit breaker
│   │   └── supabase/           # Server service_role client & browser anon client
│   └── workers/                # SQS & EventBridge Lambda handlers
├── supabase/
│   ├── migrations/             # Sequential schema, monotonic RPC, and RLS migrations
│   └── tests/                  # pgTAP RLS matrix & report version/purge tests
├── sst.config.ts               # AWS SST/OpenNext infrastructure definition
└── tasklist.md                 # Time-boxed MVP execution checklist
```

---

## REST API Surface (`src/app/api/**`)

Every handler uses `withApiHandler` (`src/lib/api/handler.ts`), returning `{ success: true, message, meta: { trace_id }, data? }` or `{ success: false, error: { code, message, trace_id, details? } }` with UUID `X-Trace-Id` headers and runtime Zod `safeParse()` validation.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/webhooks/github` | Raw-body HMAC-SHA256 verification, `X-GitHub-Delivery` dedupe, allowlist, durable DB + SQS `202` |
| `POST` | `/api/installations/sync` | Sync caller's GitHub App installations verified via `GET /user/installations` |
| `GET` | `/api/repos` | List caller's admin/maintainer repositories and subscription/recipient settings |
| `PATCH` | `/api/repos/[repoId]/subscription` | Toggle monitoring, `email_enabled`, `min_risk_level`, and registered `recipient_user_ids` |
| `GET` | `/api/reports` | Filterable report history (`repo_id`, `from`, `to`, `risk`, `status`, `q`) + keyset pagination |
| `GET` | `/api/reports/[reportId]` | Immutable report detail, version list, delivery statuses; updates `last_accessed_at` |
| `POST` | `/api/reports/[reportId]/rerun` | Live GitHub admin/maintainer check, cooldown/quotas (`2`/PR, `15m`, `5`/user/24h), `202` |
| `GET` | `/api/audit-logs` | Caller-scoped append-only audit log with keyset pagination (`created_at DESC, id DESC`) |
| `GET/PATCH/DELETE` | `/api/account` | Account profile settings & deletion (fresh re-auth + `DELETE MY ACCOUNT` phrase) |

---

## Local Development Setup

### Prerequisites
- Node.js `>= 22` and npm
- Supabase CLI (`supabase`) and Docker (for local DB + `pgTAP` tests)
- AWS CLI / SST (`sst`) for staging/production deployments
- A GitHub App registration (App ID, Private Key, Client ID/Secret, Webhook Secret) and Resend API key

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` (see `.env.example` for every variable and PED-confirmed default, including `BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5`, `PROMPT_SCHEMA_VERSION=v1`, `MAX_ANALYSES_PER_REPO_DAY=25`, `REPORT_ACTIVE_DAYS=30`, `REPORT_ARCHIVE_DAYS=90`, `REPORT_PURGE_INACTIVE_DAYS=90`, `PERMISSION_SYNC_INTERVAL_HOURS=6`, and `AUDIT_LOG_RETENTION_DAYS=365`).

### 2. Start Local Supabase & Apply Migrations
```bash
supabase start
supabase db lint
supabase test db
```

### 3. Run Locally
```bash
npm run dev
# or production build + start:
npm run build && npm run start
```
Open `http://localhost:3000`.

---

## Verification & CI Gates

All checks defined in `.github/workflows/ci.yml`:

```bash
npm run lint                  # ESLint
npm run typecheck             # TypeScript tsc --noEmit
npm test                      # Vitest unit & integration suite
npm run check:migrations      # Sequential SQL migration filename validation
supabase db lint              # Supabase schema/PLpgSQL lint
supabase test db              # pgTAP RLS matrix & version/purge lifecycle suite
npm run build                 # Next.js production build
```

---

## Deployment & Rollback (`ADR-031`, `ADR-033`)

- Maintain isolated `local`, `staging`, and `production` environments (separate Supabase projects, SST stages, GitHub Apps, and Resend keys).
- Apply backward-compatible expand/contract migrations via Supabase CLI (`supabase db push`) and deploy AWS compute/queues/alarms via SST (`npx sst deploy --stage staging` / `production`).
- Roll back application releases using a prior SST deployment snapshot; keep database migrations compatible with the active and immediately preceding release.
