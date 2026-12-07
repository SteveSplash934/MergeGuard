# MergeGuard Product & Engineering Documentation (PED)

[Project Overview](Project%20Overview%201fbe828c01808339b13981622543d241.md)

[Product Requirements Doc (PRD)](Product%20Requirements%20Doc%20(PRD)%200abe828c0180833c9ffa018bb74ee90b.md)

[MVP Definition](MVP%20Definition%2068ae828c018083e8826c014def6b8366.md)

[Product Design](Product%20Design%202ede828c018083c498b6817ed20d3fd5.md)

[System Architecture](System%20Architecture%202cde828c01808369888d01a4fb646921.md)

[Technical Specification](Technical%20Specification%20705e828c0180820db4da81d0a475434e.md)

[Data Design](Data%20Design%20fdde828c0180830db1278157a51b9059.md)

[API Specification](API%20Specification%201e6e828c018083ff994d015f1b9b4849.md)

[Project Plan](Project%20Plan%20637e828c018082a8a821818f4b6921fc.md)

[Roadmap](Roadmap%20df2e828c0180839c9cfc01a312b6bfbe.md)

[Testing Strategy](Testing%20Strategy%2099ce828c018082b8b26901581032f8f0.md)

[Deployment Runbook](Deployment%20Runbook%20076e828c018083f2bcb681dbc9473ed2.md)

[Architecture Decisions](Architecture%20Decisions%20b06e828c018083beb0c70145e8ecf7f0.md)

## PED completion status

Product and architecture decisions are locked for v1. The authoritative specifications are maintained in the linked Architecture Decisions, Data Design, API Specification, System Architecture, Technical Specification, Testing Strategy, Deployment Runbook, and Project Plan pages. Implementation proceeds in the accepted seven-stage sequence in Project Plan.

---

# Project Overview

# MergeGuard

## Project identity

- **Name:** MergeGuard
- **Code name:** None; use `mergeguard` across repositories, infrastructure, and environment configuration.

## Summary

MergeGuard is a post-merge GitHub watchdog and stakeholder-facing release translator for startup founders, engineering leads, and small/midsize teams shipping quickly without dedicated QA or release managers. It analyzes merged pull requests for high-signal risks and creates plain-English release briefs delivered by email and retained in a dashboard.

## Problem and opportunity

Merged changes can introduce silent breaking changes, unsafe database migrations, or environment/configuration drift. Teams also spend time translating technical diffs into release notes that nontechnical stakeholders can understand. MergeGuard combines risk triage with a stakeholder-ready release digest rather than acting as a noisy inline review bot.

## Product goals and success signals

- Deploy a production-ready MVP usable immediately on personal and team repositories, with a clean path to monetizable B2B SaaS.
- Complete the end-to-end journey reliably: install/connect, enable a repository, receive a report after merge, and inspect it in the dashboard.
- Track active watched repositories, successful webhook-to-report completion, high-risk detections, and time saved preparing release notes.
- Launch readiness: live AWS deployment; sign-in; repo monitoring toggle; real merged PR analyzed; structured report persisted in Supabase and visible in UI; formatted Resend email received when eligible.

## Audience

- Primary: startup founders, engineering leads, and small/midsize teams shipping quickly without QA/release managers.
- Report readers may include nontechnical stakeholders; notification recipients must be active, registered MergeGuard users (per ADR-015).

## High-level capabilities

GitHub App connection and repository management; verified post-merge webhook ingestion; Bedrock risk analysis; structured reports and release notes; email fan-out; report history/search; scoped activity log; status and failure notifications; account and installation management.

## Scope

**In scope:** GitHub only; merged PRs; public/private repositories accessible through installations with user admin/maintainer permission; single-user accounts with multiple installations; shared repository/report records with per-user subscriptions; AWS serverless processing; Supabase relational storage.

**Out of scope for v1:** GitLab/Bitbucket, Slack/Discord, pre-merge review, user-defined prompts/models, complex team RBAC.

## Stack

Next.js App Router/React, shadcn/ui, Lucide, Google Fonts via `next/font/google`; Better Auth; GitHub App and webhooks; Supabase Postgres; AWS SST + OpenNext, CloudFront/Lambda, SQS/DLQ, EventBridge, DynamoDB, Bedrock, IAM, SNS/CloudWatch; Resend.

## Current status

All v1 decisions are locked; ready for Stage 1 implementation.

---

# Product Requirements Doc (PRD)

# Product Requirements Document — MergeGuard

## Product overview

Post-merge GitHub risk watchdog and plain-English release-brief generator for fast-shipping startup and small/midsize teams.

## Problem

Silent breaking changes, risky DB migrations, and environment/config drift can reach production. Teams lack high-signal post-merge triage and spend time writing stakeholder-friendly release notes.

## Objectives

- Analyze merged PRs end-to-end with reliable webhook processing.
- Surface six agreed risk categories with four severity levels and uncertainty markers.
- Persist readable reports and deliver eligible email briefs independently of analysis.
- Provide repository controls, history, audit/activity, and operational failure visibility.

## Success signals

Track watched repositories, webhook-to-report completion without failures, high-risk issues flagged before production impact, and time saved on release notes. Accepted ADR-030 SLOs: webhook acknowledgment p95 < 500 ms; standard-diff completion p95 < 60 s; dashboard/API availability 99.5%.

## Users and access

- Founders, engineering leads, and small/midsize teams.
- Better Auth user accounts; one user may connect multiple GitHub App installations.
- A single installation may be connected to multiple MergeGuard users.
- Repo visibility/monitoring is filtered to repositories where the authenticated user personally has admin/maintainer access.
- V1 notification recipients must be active registered MergeGuard users; external email addresses are not allowed. Account email is the default.

## Core journey

Visit → Better Auth sign-in or GitHub App setup entry → verify installation ownership → browse eligible repositories → enable monitoring (register shared webhook if first active subscriber) → merge PR → verify/queue webhook → analyze → persist report → email eligible subscription recipients → view report and activity.

## Functional requirements

- GitHub App installation, including direct GitHub install and authenticated dashboard connect via Setup URL `/setup/github` with Redirect on update. Verify ownership using the user's GitHub access token and `GET /user/installations`; never trust raw `installation_id` query parameters alone.
- One shared canonical repository and one GitHub webhook per repo; per-user subscription settings and dashboard scope.
- Process only closed PRs with `merged=true`; filter low-signal files and avoid draft/commit noise.
- Verify webhook HMAC-SHA256 `X-Hub-Signature-256`; reject invalid signatures with 401; deduplicate by `X-GitHub-Delivery` and PR identity.
- Analyze six categories: breaking API/interface changes; destructive/unsafe DB migrations; environment/config drift; authn/authz regressions; security vulnerabilities; dependency/runtime compatibility.
- Severity: Low, Medium, High, Critical. Explicitly mark ambiguous/low-confidence findings `uncertain`.
- Report includes overall risk, plain-English summary, findings with file/line references, recommended actions, stakeholder release notes, status, and GitHub PR link.
- Large diff policy: strip lockfiles/build artifacts; prioritize source/schema/config; analyze within model token budget; mark partial and list skipped files.
- Bounded exponential-backoff retries for transient Bedrock errors/invalid structured output; exhausted retries produce failed status and diagnostics.
- Enforce idempotency on `(github_repo_id, pr_number, head_sha)` and delivery IDs.
- Persist canonical report before independently queued email delivery. Track per-recipient pending/sent/failed; retry boundedly without rerunning analysis.
- Email settings per subscription: `email_enabled`, `min_risk_level`; analyze and persist all reports regardless. Email only when enabled and threshold met.
- Per-subscription recipient list defaults to account email; changes apply to future analyses only.
- Report statuses: queued, analyzing, delayed, completed, partial, failed. Delivery statuses: pending, sent, failed.
- Monitoring off or access lost stops new monitoring but retains linked historical reports read-only under retention policy.
- Reports page filters via URL params: repository, date range, risk level, analysis status, PR title/number search.
- Dashboard actionable alerts for delayed/failed analyses and failed email deliveries.
- Scoped Activity/Audit Log for own actions and repository-level state transitions.
- Account deletion requires fresh Better Auth re-authentication and typed phrase such as `DELETE MY ACCOUNT`.

## Non-functional requirements and constraints

Speed to MVP, low infrastructure cost, serverless execution limits, token/diff budgets, robust retries/idempotency, least-privilege IAM, secure secret/token handling, and low noise. Accepted ADR-030 SLOs: webhook acknowledgment p95 < 500 ms; standard-diff completion p95 < 60 s; dashboard/API availability 99.5%.

## Dependencies

GitHub App/API/webhooks; Better Auth; Supabase Postgres; AWS Bedrock, SQS, Lambda, EventBridge, DynamoDB, CloudFront, IAM, SNS, CloudWatch; Resend; SST/OpenNext.

## Explicit exclusions

GitLab/Bitbucket; Slack/Discord; pre-merge review; custom prompts/models; complex team RBAC.

## Launch criteria

Live AWS deployment; sign-in; enable a real repository; merge a real PR; report persisted and visible; eligible formatted email received. Full QA/security criteria to be defined in Testing Strategy.

---

# MVP Definition

# MVP Definition — MergeGuard

## MVP outcome

A production-deployed post-merge GitHub watchdog that analyzes real merged PRs, persists structured risk/release reports, emails eligible recipients, and exposes repository/report management.

## Must-have scope

- Better Auth sign-in and GitHub App installation linking.
- Repository list, monitoring toggle, recipient and notification settings.
- Verified GitHub webhook route, durable idempotent queueing, SQS + DLQ, Lambda analysis consumer.
- Bedrock structured JSON analysis with six risk categories, four severities, uncertainty and partial/failed states.
- Supabase report persistence; independent email delivery queue/job via Resend.
- Next.js dashboard: Overview, Repositories, Reports/detail, Activity/Audit Log, Account Settings.
- Retention cleanup, permission sync, operational alerting, account/installation disconnect and deletion.

## User journey

Connect/install GitHub App → choose an eligible repository → enable monitoring → merge PR → report queued/analyzed → report committed → eligible recipient email sent → inspect report in dashboard.

## MVP exclusions

GitLab/Bitbucket; Slack/Discord; pre-merge reviews; custom prompts/models; complex team RBAC.

## Definition of done

Live deployment; user can sign in, connect an installation, enable monitoring, merge a real PR, see a persisted structured report, and receive the expected Resend email. Queue/retry/security/deletion paths must be tested before public launch.

## Delivery constraint

Aim for a functional core MVP build in 30–40 minutes, then rapidly harden UI and documentation. This is an aspiration, not a validated delivery estimate.

---

# Product Design

# Product Design — MergeGuard

## Design direction

React/Next.js App Router UI using shadcn/ui, Lucide icons, and Google Fonts loaded through `next/font/google`. Design should prioritize high-signal risk triage, clear plain-English summaries, and fast repository/report workflows.

## Information architecture

- **Overview:** 30-day summary metrics, recent high-risk alerts, pipeline status, actionable delayed/failed analysis and email alerts.
- **Repositories:** connected repos, monitoring toggles, recipient list, email enablement and minimum-risk threshold.
- **Reports:** searchable/filterable history and report detail.
- **Activity / Audit Log:** user-scoped actions and repository monitoring state transitions.
- **Account Settings:** GitHub App installations, disconnect, account deletion.

## Report detail

Show overall risk level; summary; findings with file/line references; recommended actions; uncertainty flags; stakeholder release notes; analysis status; direct GitHub PR link; delivery statuses/retry details where relevant. Provide controls to switch between immutable report versions (v1, v2, etc.) with a “Latest” badge on the latest version (ADR-019). Show the manual rerun action only to GitHub repo admins/maintainers, and enable it only when live permission checks pass (ADR-016).

## Reports filters

Repository selector, date range, risk level (Low/Medium/High/Critical), analysis status (queued/analyzing/delayed/completed/partial/failed), and PR title or number search. Filters use URL search parameters.

## States and accessibility

Clearly distinguish queued, analyzing, delayed, completed, partial, failed; distinguish email pending/sent/failed. Include actionable messaging for delayed/failed work. Exact visual tokens, responsive breakpoints, empty states, and accessibility acceptance criteria remain to be specified.

---

# System Architecture

# System Architecture — MergeGuard

## Architecture decision

Consolidate the application on AWS. Remove Firebase App Hosting. Keep Supabase Postgres as primary relational database.

## Deployment topology

SST with OpenNext defines infrastructure in `sst.config.ts` and deploys through CLI (`npx sst deploy`), with no manual AWS console configuration as the intended workflow.

- Next.js frontend/API routes via CloudFront + Lambda.
- AWS Lambda background workers consume SQS.
- SQS analysis queue and dead-letter queue; independent email delivery queue/step after report commit.
- EventBridge schedules retention cleanup and permission synchronization Lambdas.
- DynamoDB stores shared circuit-breaker state.
- Bedrock permissions granted via IAM.
- SNS + CloudWatch Alarms deliver operator alerts to `OPERATOR_ALERT_EMAIL`.
- Supabase Postgres stores Better Auth sessions and application relational data.

## Main flow

GitHub webhook → verify HMAC and delivery idempotency → persist queued state → enqueue SQS → Lambda fetches PR diff and calls Bedrock → persist canonical report → enqueue email fan-out → per-recipient Resend delivery and status tracking. Analysis and email failures/retries are isolated.

## GitHub integration

GitHub App installation; one canonical repository/webhook; multiple MergeGuard users may connect installations and subscribe independently. Verify installation ownership with authenticated GitHub token via `GET /user/installations`. User access to repos requires admin/maintainer permission.

## Resilience

SQS visibility timeout and bounded exponential backoff for GitHub/Bedrock throttling; status delayed. DLQ for exhausted processing. API circuit breakers for GitHub and Bedrock, state in DynamoDB (chosen over earlier Supabase/DynamoDB option), with half-open probes. Email retries never rerun analysis.

## Lifecycle and synchronization

Webhook-reactive and scheduled permission sync every configurable interval (default proposal 6h). EventBridge/Lambda cleanup enforces active/archive/purge retention and inactivity access tracking.

## Security and operations

HMAC-SHA256 validation; least-privilege IAM; short-lived installation tokens minted on demand; encrypt any persisted OAuth token with AES-256-GCM via `ENCRYPTION_KEY` accessible only to server-side integration modules. Raw diffs remain transient in memory. CloudWatch logs/metrics and SNS/CloudWatch alarms for DLQ, circuit breaker open, and scheduled job failures.

## Explicitly not selected

Firebase App Hosting, Docker-based background deployment, GitLab/Bitbucket, Slack/Discord.

## Final AWS SST topology and operational targets

SST/OpenNext is the infrastructure source of truth in `sst.config.ts`; deploy with `sst deploy`. All application compute runs on AWS; Supabase Postgres remains the external primary relational database.

- CloudFront + Lambda: Next.js frontend and API Route Handlers.
- SQS analysis queue + DLQ: durable merged-PR analysis jobs; Lambda workers consume the queue.
- Independent delivery queue/worker path: Resend fan-out and per-recipient delivery status; email failure never reruns analysis.
- EventBridge + Lambda: retention cleanup and six-hour permission synchronization (configurable).
- DynamoDB: shared API circuit-breaker state, including half-open probes.
- Bedrock: model inference through least-privilege IAM.
- CloudWatch logs/metrics/alarms + SNS: operational telemetry and email alerts to `OPERATOR_ALERT_EMAIL`.
- Supabase Postgres: Better Auth sessions and application relational records.

### Environment isolation

Separate `local`, `staging`, and `production` configurations, Supabase projects, SST stages/AWS resources, GitHub App registrations, Resend domains/keys, and secrets. Never reuse production credentials in local or staging.

### SLOs and alerts

- Webhook acknowledgment: p95 under 500 ms.
- Standard-diff merge-to-report completion: p95 under 60 seconds.
- Dashboard/API availability: 99.5%.
- Alert when SQS DLQ visible messages > 0; API circuit breaker enters OPEN; EventBridge scheduled job fails; or worker error rate > 5% over 15 minutes.
- Instrument SLOs and alarm metrics in CloudWatch. Keep proprietary PR metadata and PII out of logs/alerts.

### Deployment and rollback

Deploy Next.js/OpenNext, SQS/DLQ, Lambda workers, EventBridge schedules, DynamoDB circuit-breaker state, and CloudWatch/SNS alarms through SST. Roll back application releases to a prior SST deployment snapshot. Database migrations must be backward-compatible expand/contract changes; application rollback must remain compatible with the deployed schema.

---

# Technical Specification

# Technical Specification — MergeGuard

## Application and libraries

- Next.js App Router + React; shadcn/ui; Lucide; Google Fonts via `next/font/google`.
- SST + OpenNext; `sst.config.ts`; deploy with `npx sst deploy`.
- Better Auth; Supabase Postgres.
- GitHub App/API/webhooks; AWS Bedrock; SQS + DLQ; Lambda; EventBridge; DynamoDB; CloudFront; IAM; SNS/CloudWatch; Resend.

## Webhook contract

Accept GitHub PR webhook events; analyze only `closed` events where `merged=true`. Validate `X-Hub-Signature-256` using HMAC-SHA256 and return 401 on invalid signatures. Deduplicate delivery IDs from `X-GitHub-Delivery`. Persist idempotent queued work before enqueueing.

## Analysis contract

Output structured JSON with overall risk, plain-English summary, findings (category, severity, file/line references, uncertainty flag, evidence), recommended actions, stakeholder release notes, skipped files, status, and diagnostic details when failed.

## Categories and severity

Categories: breaking API/interface; destructive/unsafe database migration; environment/config drift; authentication/authorization regression; security vulnerability; dependency/runtime compatibility. Severity: Low, Medium, High, Critical. Mark ambiguous/low-confidence findings uncertain.

## Diff handling and retry

Strip lockfiles/build artifacts; prioritize critical source/schema/config within model token budget; partial status lists skipped files. Bounded backoff for transient Bedrock errors or invalid structured output. Rate limits cause delayed status and SQS requeue/visibility timeout backoff. Email delivery is independent and bounded-retry.

## Environment configuration (confirmed names/defaults)

- `REPORT_ACTIVE_DAYS=30`
- `REPORT_ARCHIVE_DAYS=90`
- `REPORT_PURGE_INACTIVE_DAYS=90`
- `PERMISSION_SYNC_INTERVAL_HOURS=6` (example/default proposal)
- `ENCRYPTION_KEY` (only if user OAuth tokens persist)
- `OPERATOR_ALERT_EMAIL`

GitHub App keys/secrets, Supabase credentials, Bedrock/Resend config, and AWS settings are required operationally.

## Status enums

Analysis: queued, analyzing, delayed, completed, partial, failed. Delivery: pending, sent, failed.

## Security

Installation tokens minted on demand; don't persist unless necessary. Any persisted user OAuth token encrypted at rest AES-256-GCM. Raw diffs discarded after analysis. Validate webhook signatures and scope all report/audit access.

## Final model, safety, budgets, and environment contract

- Bedrock output is structured JSON validated at runtime against a versioned Zod schema identified by `PROMPT_SCHEMA_VERSION`. Reject malformed output and retry within the bounded SQS/worker policy before marking the report failed.
- Treat PR descriptions, repository metadata, code, comments, and diffs as untrusted input. Wrap supplied material in explicit XML data delimiters; tell the model to ignore embedded instructions; prohibit raw code excerpts in output; require every finding to reference valid diff file paths and line ranges.
- Enforce `MAX_DIFF_BYTES` and `MAX_INPUT_TOKENS_PER_PR`; prioritize critical files and mark omitted content partial with counts/paths. Enforce `MAX_ANALYSES_PER_REPO_DAY=25`; defer over-cap work as delayed with backoff and dashboard visibility.
- v1 SLOs: webhook acknowledgment p95 < 500 ms; standard-diff merge-to-report p95 < 60 seconds; dashboard/API availability 99.5%.
- Maintain isolated local, staging, production environments with separate Supabase projects, SST stages, GitHub App registrations, Resend domains/keys, and secrets.
- GitHub event allowlist: merged `pull_request` (closed and merged=true) plus installation/repository/permission lifecycle events `installation`, `installation_repositories`, `member`, `team`, `repository`. Other signature-valid events are 200 no-ops.

---

# Data Design

# Data Design — MergeGuard

## Primary store

Supabase Postgres is the primary relational database for Better Auth sessions and application data. DynamoDB stores circuit-breaker state.

## Confirmed entities

- **users / Better Auth sessions:** account identity and authentication.
- **github_installations:** canonical installation metadata and active state.
- **user_github_installations:** many-to-many link; one user may connect multiple personal/org installations and an installation may connect to multiple MergeGuard users.
- **github_repositories:** canonical repository identity and metadata: `github_repo_id`, `installation_id`, `owner`, `name`, `full_name`, `visibility`, `default_branch`, `last_synced_at`, active/webhook state, subscriber count.
- **user_repo_subscriptions:** per-user repository toggle, email_enabled, min_risk_level, subscription status and user-specific settings; recipient membership is normalized in `subscription_recipients (subscription_id, user_id)` with `ON DELETE CASCADE`.
- **pr_reports:** immutable report versions uniquely identified by `(canonical_pr_id, version)` under `canonical_prs`; PR metadata and structured report, analysis status, created timestamp, retention state.
- **report_deliveries / user_report_access:** links canonical report to each active subscription at merge time; per-recipient delivery status and user-specific last_accessed_at tracking. New active subscribers can view repo reports, with access tracking created on first view.
- **audit_logs:** append-only records with `actor_user_id`, `action`, `resource_type`, `resource_id`, `metadata`, `created_at`; scoped user/repository visibility.
- **webhook_deliveries / idempotency records:** unique GitHub delivery IDs and PR identity constraints.

## Constraints and access

- Unique idempotency constraints on `(github_repo_id, pr_number, head_sha)` and `X-GitHub-Delivery`.
- Shared report visible to active subscribers; proactive email fan-out only to subscriptions active at merge time.
- Unsubscribe or permission loss preserves read-only access to previously linked historical reports.
- Deletion hard-deletes user profile, subscriptions, recipient lists, and unshared reports; shared reports/access must remain for other subscribers. Account deletion also removes orphaned webhooks.
- Audit log append-only; user sees only own actions and permitted repository-level transitions.

## Retention

Lifecycle starts at report `created_at`: active for `REPORT_ACTIVE_DAYS=30`, archived for `REPORT_ARCHIVE_DAYS=90`. Purge after inactivity exceeds `REPORT_PURGE_INACTIVE_DAYS=90`; any dashboard read updates user-specific `last_accessed_at` and resets inactivity timer. EventBridge-scheduled Lambda performs cleanup. Retention is evaluated per canonical PR using linked-user access timestamps; a view by any linked user keeps shared reports alive. At purge, delete report versions, deliveries, and access links while retaining a scrubbed canonical PR tombstone for webhook idempotency.

## Canonical PR identity, report versions, and access

- `canonical_prs` is keyed by `(canonical_repo_id, pr_number, head_sha)`.
- `user_report_access` links users to the canonical PR, not to individual report versions. Access to that canonical PR includes all report versions, including future manual reruns.
- Viewing any version updates `last_accessed_at` on the user's canonical PR access link.
- Each immutable `pr_reports` row has a unique `(canonical_pr_id, version)`; version numbering starts at 1.
- `supersedes_report_id` references the immediately preceding version; it is NULL on version 1.
- Maintain `is_latest` transactionally. A partial unique index on `(canonical_pr_id)` where `is_latest = true` permits at most one latest version. Only a completion with a strictly greater version may replace the current latest pointer; out-of-order completions cannot regress it.

## Audit retention and schema change control

- `AUDIT_LOG_RETENTION_DAYS=365` is the default and is configurable through environment.
- The scheduled EventBridge + Lambda maintenance job purges audit rows past retention.
- Anonymized account-deletion compliance tombstones (redacted user UUID hash and timestamp) are retained for the same period.
- All Supabase schema, index, function, and RLS changes are made only through sequential, version-controlled SQL migration files in `supabase/migrations/*.sql`, executed through Supabase CLI in CI/CD. No manual production-dashboard schema edits.

## Finalized relational schema

All tables use UUID primary keys unless a provider-native ID is explicitly identified. Foreign keys, uniqueness, check constraints, and supporting indexes are created in sequential SQL migrations. Exact physical types may be represented by standard Postgres equivalents; constraints below are normative.

### Core tables and fields

- `canonical_prs`: `id`, `canonical_repo_id`, `pr_number`, `title`, `html_url`, `base_branch`, `head_branch`, `head_sha`, `author_github_login`, `merged_by_github_login`, `merged_at`, `lifecycle_state` (`active|archived|purged`), `created_at`. Unique `(canonical_repo_id, pr_number, head_sha)`.
- `pr_reports`: `id`, `canonical_pr_id`, `version`, `is_latest`, `supersedes_report_id`, `triggered_by_user_id` (NULL for webhook runs), `status` (`queued|analyzing|delayed|completed|partial|failed`), `overall_risk` (`Low|Medium|High|Critical`, NULL until completed/partial), `report_payload` JSONB, `partial_metadata` JSONB, `model_id`, `prompt_version`, `input_tokens`, `output_tokens`, `error_code`, `started_at`, `completed_at`, `created_at`. Unique `(canonical_pr_id, version)`; `supersedes_report_id` references the immediately preceding version and is NULL for version 1.
- `user_report_access`: user-to-canonical-PR access link, including `last_accessed_at`; it is not version-specific. A linked user sees all versions, including future reruns. Viewing any version updates this link timestamp.
- `report_deliveries`: per-recipient/per-report delivery status (`pending|sent|failed`), attempts, and timestamps; email delivery is independent of analysis.
- `audit_logs`: append-only actor/action/resource/metadata/timestamp records, scoped to the user's own actions and permitted repository-level transitions.
- Existing canonical entities remain: users/Better Auth sessions, `github_installations`, `user_github_installations`, `github_repositories`, `user_repo_subscriptions`, and webhook delivery/idempotency records.

### Constraints, indexes, and lifecycle

- Enforce unique canonical PR identity and unique report version pair.
- Enforce at most one latest report with partial unique index `UNIQUE (canonical_pr_id) WHERE is_latest = true`. Update in a transaction; a completing worker may set latest only if its version is strictly greater than the current latest version.
- Use foreign keys and indexes for all relationship joins and common report/audit listing filters. Report and audit keyset pagination uses `(created_at DESC, id DESC)`.
- On retention purge, hard-delete all `pr_reports`, `report_deliveries`, and `user_report_access` rows for the canonical PR. Retain the `canonical_prs` tombstone with `lifecycle_state='purged'` and scrubbed title/author metadata. Duplicate webhook redeliveries matching its canonical identity remain no-ops and must never recreate reports.
- Audit retention defaults to `AUDIT_LOG_RETENTION_DAYS=365`; EventBridge/Lambda purges eligible audit records. Retain anonymized account-deletion tombstones (redacted user UUID hash + timestamp) for the same period.

### RLS and authorization contract

- Enable RLS on every application table; revoke default table access from `anon` and `authenticated` unless a narrowly scoped policy explicitly grants it. No client-side `service_role` key.
- Next.js API routes must verify Better Auth session and the applicable active subscription/access link. RLS independently enforces row scope for any client/session query.
- Active subscribers can read all repository reports; unsubscribed or permission-lost historical viewers can read only canonical PRs linked before deactivation. Unrelated users receive zero rows/rejection. Access links are canonical-PR-level.
- `service_role` is restricted to server-side AWS Lambda workers and controlled server operations; never expose it to browser clients.
- Automated pgTAP tests in CI must assert allowed and denied (zero-row/rejected) paths for every table under `anon`, `authenticated` (active subscriber, unsubscribed historical viewer, unrelated user), and `service_role`, including active, archived, and purged report states.

### Schema change management

All schema, index, function, and RLS changes are sequential, version-controlled SQL migration files under `supabase/migrations/*.sql`, run via Supabase CLI in CI/CD. Production dashboard schema edits are prohibited. Use backward-compatible expand/contract migrations.

### Supporting entity fields and policy matrix

- `github_installations`: GitHub installation ID (unique), account login/type, active state, created/updated timestamps.
- `user_github_installations`: user ID, installation ID, linked timestamp; unique user/installation pair.
- `github_repositories`: GitHub repo ID (unique), installation ID, owner/name/full name, visibility, default branch, last sync time, active/webhook state, active subscriber count.
- `user_repo_subscriptions`: user ID, canonical repository ID, enabled/status, email-enabled flag, minimum risk level, created/updated timestamps; unique user/repository pair. Recipient membership is stored in `subscription_recipients (subscription_id, user_id)`, with foreign keys using `ON DELETE CASCADE` so deleting a user account automatically removes its recipient links.
- `webhook_deliveries`: GitHub delivery ID (unique), event type/action, canonical identity when applicable, processing outcome, received timestamp. Keep payloads and sensitive request bodies out of logs.
- `audit_logs`: ID, actor user ID, action, resource type/ID, sanitized metadata JSONB, created timestamp. Retention and deletion tombstone policy is defined above.
- `report_deliveries`: ID, report ID, recipient user ID, status, attempt count, last error code, sent/created/updated timestamps; unique report/recipient pair per delivery intent.

RLS intent by table family: authentication/session rows are accessible only to their owning user and trusted auth server; installation links and subscriptions are user-scoped; canonical repository and PR/report rows are readable only through active subscription or a retained user access link; delivery rows are visible only to the intended recipient and authorized repository owner scope; audit rows are limited to the actor and permitted repository-level transitions; webhook idempotency and operational records are server-only. `service_role` is server-side only. Purged canonical PR tombstones expose no report content and remain inaccessible through ordinary report APIs.

---

# API Specification

# API Specification — MergeGuard

## API surface

Next.js App Router Route Handlers deployed through SST/OpenNext on AWS Lambda. The finalized endpoint inventory, methods, pagination, response envelope, and authorization invariants are specified in the Final REST endpoint contracts section below.

## GitHub webhook

- Receive PR and installation/repository/permission-related events.
- Validate HMAC-SHA256 against `X-Hub-Signature-256`; invalid signature → 401.
- Deduplicate `X-GitHub-Delivery`.
- Analyze only merged PRs (`closed` + `merged=true`).
- Persist idempotent queued record and enqueue SQS before acknowledging.

## Integration and authorization

- Better Auth handles MergeGuard login.
- GitHub App Setup URL `/setup/github` supports direct install and dashboard-initiated connect; enable Redirect on update.
- Verify installation ownership using authenticated user's GitHub access token and `GET /user/installations`; do not trust query installation IDs alone.
- Check repo admin/maintainer permission reactively and on scheduled sync.

## Core route groups (conceptual)

- Auth/session and GitHub installation binding.
- Repository listing, sync, monitoring enable/disable, recipient/notification settings.
- Report listing, filters, detail, access tracking.
- Activity/audit log retrieval.
- Account disconnect/deletion.
- Webhook ingestion.
- Internal worker callbacks/status updates if needed.

## Async processing

Webhook route verifies and persists; SQS worker analyzes; report commit triggers independent delivery jobs. SQS/DLQ and bounded retries handle transient failures. Circuit breakers protect GitHub/Bedrock clients.

## Data visibility

All active subscribers can view canonical repository reports. Email fan-out targets only subscribers active at merge time and respects each subscription's email_enabled and min_risk_level settings. Per-recipient delivery statuses are visible. Unsubscribed/permission-lost users retain read-only access to reports already linked.

## Error semantics

Invalid signature: 401. Duplicate deliveries: idempotent no-op. Analysis and email failure states surfaced separately.

## API response contract (Next.js Route Handlers + Zod)

All application API responses use a consistent JSON envelope. HTTP status communicates outcome; response bodies contain user-safe data only. A centralized `withApiHandler` wrapper is mandatory for every route handler.

### Success

- With data: `{ success: true, message, meta: { trace_id }, data }`.
- Without data: `{ success: true, message, meta: { trace_id } }`; use 204 only with no response body.
- Success statuses: 200, 201, 202. Manual rerun accepted/queued returns 202.

### Errors

- Standard: `{ success: false, error: { code, message, trace_id } }`.
- Validation (422): add `details: [{ field, message }]`.
- 400 malformed JSON; 401 unauthenticated/invalid webhook signature; 403 forbidden; 404 missing or inaccessible resource; 409 duplicate/in-progress/cooldown conflict; 429 rerun quota; 500 unexpected internal failure; 503 temporary upstream/queue/database unavailability.
- Never expose exception messages, stack traces, SQL, table names, AWS ARNs, or raw provider errors. Use stable UPPER_SNAKE_CASE error codes. Never return HTTP 200 for failed operations.

### Trace IDs and wrapper

Generate a UUIDv4 `trace_id` at request start (or inherit a trusted edge-generated `X-Request-Id`); include it in `X-Trace-Id`, success `meta.trace_id`, error `error.trace_id`, and structured logs. Wrapper safely parses JSON, maps Zod `safeParse()` issues to 422, maps typed AppErrors, and catches unknown failures as sanitized 500 responses. Validate request bodies and search params at runtime; do not trust TypeScript assertions or call Zod `.parse()` directly in handlers.

### Webhook behavior

Verify `X-Hub-Signature-256` before parsing business payloads. Return 202 only after the idempotency record is persisted in Supabase and the job is durably enqueued to SQS. If Supabase or SQS is unavailable, return 503 so GitHub retries delivery. Duplicate delivery IDs are idempotent no-ops.

### Logging and outbound calls

Route logs include trace ID, HTTP method, route pathname, status, latency, approved internal UUIDs, error code, and sanitized diagnostics only. Do not log request bodies, PR titles, branch names, file paths, diffs, prompts/responses, or email addresses. Apply explicit AbortSignal timeouts to outbound GitHub, Supabase, and AWS calls and respect shared circuit-breaker state.

### Stable error codes

`UNAUTHORIZED`, `FORBIDDEN`, `GITHUB_PERMISSION_REQUIRED`, `REPOSITORY_NOT_FOUND`, `REPORT_NOT_FOUND`, `SUBSCRIPTION_INACTIVE`, `RERUN_IN_PROGRESS`, `RERUN_COOLDOWN_ACTIVE`, `RERUN_LIMIT_EXCEEDED`, `VALIDATION_ERROR`, `MALFORMED_JSON`, `SERVICE_UNAVAILABLE`, `INTERNAL_SERVER_ERROR`.

## Confirmed API and report behavior

- Use Next.js App Router Route Handlers under `/api/**` as the sole v1 application API; no separate public versioned API in v1. Organize by auth, GitHub webhook, repos, reports, audit logs, and account domains; a versioned surface may be added later.
- Each rerun creates a separate immutable `pr_reports` row with version n+1 and `supersedes_report_id`, under the shared repo/PR/head SHA identity. History lists versions descending and marks the latest with `is_latest=true`.
- v1 uses only Low/Medium/High/Critical; no numeric risk score.
- Partial analyses assign overall risk based on analyzed prioritized files, show a prominent `partial` badge, and include `partial_metadata` with analyzed count, skipped count, and skipped paths.
- Active subscribers can view all canonical reports, including pre-subscription and archived reports, until purge. After unsubscribe or permission loss, read-only access is limited to reports already linked to that user; new reports are inaccessible until access is restored.
- Only currently authorized GitHub admins/maintainers can rerun; check permissions live. Rerun limits: `MAX_RERUNS_PER_PR=2`, `RERUN_COOLDOWN_MINUTES=15`, `MAX_RERUNS_PER_USER_DAY=5` rolling 24 hours. Block while queued, analyzing, or delayed.

## Final REST endpoint contracts

All routes are Next.js App Router Route Handlers under `/api/**`, use `withApiHandler`, runtime Zod validation, the standard success/error envelope, and authenticated user scope except the signed GitHub webhook. No separate public versioned API in v1.

| Method | Path | Contract |
| --- | --- | --- |
| POST | `/api/webhooks/github` | Verify HMAC-SHA256 before processing; deduplicate delivery ID; process merged PR and access/lifecycle allowlist only. Return 202 after Supabase idempotency write and SQS durable enqueue; 503 on dependency failure. Other verified event types return 200 no-op. |
| POST | `/api/installations/sync` | Authenticated sync of the caller's GitHub installations/repositories; verify installation ownership with GitHub API. |
| GET | `/api/repos` | List repositories where caller currently has admin/maintainer access, with subscription state and cached metadata. |
| PATCH | `/api/repos/[repoId]/subscription` | Enable/disable monitoring and update recipient/notification preferences; validate recipients are active registered MergeGuard users. |
| GET | `/api/reports` | List accessible reports with repository/date/risk/status/PR filters and keyset pagination. |
| GET | `/api/reports/[reportId]` | Fetch accessible immutable report version; viewing updates the user's canonical PR access timestamp. |
| POST | `/api/reports/[reportId]/rerun` | Require live GitHub admin/maintainer check; create immutable next version and return 202. Enforce rerun quotas/cooldown and block active jobs. |
| GET | `/api/audit-logs` | Return caller-scoped audit activity with keyset pagination. |
| GET/PATCH/DELETE | `/api/account` | Read/update account settings; deletion requires fresh re-authentication and typed confirmation phrase. |

### Pagination

Report history and audit logs use keyset cursors with `cursor` and `limit`; default limit 25, maximum 100. Deterministic ordering is `created_at DESC, id DESC`. Cursor is opaque and validated; clients must not construct trusted authorization claims from it.

### Request/response conventions

- Success: `{ success: true, message, meta: { trace_id }, data }`; no-data success omits data. Use 204 only with an empty body.
- Error: `{ success: false, error: { code, message, trace_id } }`; validation 422 may include `details: [{ field, message }]`.
- Status mapping: 400 malformed JSON; 401 unauthenticated/invalid webhook signature; 403 forbidden; 404 missing or inaccessible; 409 conflict/in-progress/cooldown; 422 invalid input; 429 quota; 500 unexpected failure; 503 temporary dependency/queue/database unavailability.
- UUID trace ID is emitted in `X-Trace-Id`, response envelope, and structured logs. Never expose provider errors, stack traces, SQL, table names, or AWS ARNs.
- Stable error codes include `UNAUTHORIZED`, `FORBIDDEN`, `GITHUB_PERMISSION_REQUIRED`, `REPOSITORY_NOT_FOUND`, `REPORT_NOT_FOUND`, `SUBSCRIPTION_INACTIVE`, `RERUN_IN_PROGRESS`, `RERUN_COOLDOWN_ACTIVE`, `RERUN_LIMIT_EXCEEDED`, `VALIDATION_ERROR`, `MALFORMED_JSON`, `SERVICE_UNAVAILABLE`, and `INTERNAL_SERVER_ERROR`.

### Endpoint-level invariants

- A report detail read must authorize through canonical PR access and update that user's `last_accessed_at`.
- Reruns are admin/maintainer-only, verified live against GitHub, with `MAX_RERUNS_PER_PR=2`, `RERUN_COOLDOWN_MINUTES=15`, and `MAX_RERUNS_PER_USER_DAY=5` rolling 24 hours.
- Webhook allowlist: `pull_request` closed+merged; `installation`, `installation_repositories`, `member`, `team`, `repository`. Verified unhandled event types return 200 no-op.

### Request schemas and route behavior

- `POST /api/installations/sync`: authenticated request; optional validated installation selector only as a hint, never proof of ownership. Server verifies caller's installation membership against GitHub. Returns synchronized installation/repository counts and sync timestamp.
- `GET /api/repos`: supports validated search/filter and cursor/limit where paginated. Returns repository identity, metadata, current subscription state, and caller's permission state.
- `PATCH /api/repos/[repoId]/subscription`: Zod-validated partial update for `enabled`, registered recipient user IDs, `email_enabled`, and `min_risk_level`. Reject unknown/inactive recipients and unauthorized repositories.
- `GET /api/reports`: validated filters for repository, date range, risk, status, and PR number/title search; cursor/limit pagination. Return report summary fields and version/latest markers, not source excerpts.
- `GET /api/reports/[reportId]`: returns immutable report payload, partial metadata, status, version/supersedes/latest fields, and PR link only after canonical access authorization. Update access timestamp transactionally.
- `POST /api/reports/[reportId]/rerun`: empty or schema-validated request; user identity is derived from Better Auth session, never caller-supplied. Live-check GitHub admin/maintainer permission, enforce quotas/cooldown/in-flight guard, enqueue next version, return 202.
- `GET /api/audit-logs`: validated cursor/limit and optional resource/action filters; enforce actor/repository scope.
- `GET/PATCH/DELETE /api/account`: return/update allowed profile settings; deletion requires fresh re-authentication and typed confirmation phrase. Do not accept user IDs to select another account.
- `POST /api/webhooks/github`: raw request bytes are used for HMAC verification before trusting/parsing payload fields. Valid but unhandled event types return 200 no-op. For handled events, idempotency write and SQS send must both succeed before 202; failure returns 503.

All request bodies and query parameters use runtime Zod `safeParse`. Unknown fields are rejected or explicitly stripped by schema policy; route handlers never trust TypeScript casts as validation. Response payloads are typed from shared schemas and all errors use the documented envelope.

---

# Project Plan

# Project Plan — MergeGuard

## Current phase

Product definition and architecture decisions are locked. Implementation begins with Stage 1 (Supabase schema, migrations, and pgTAP/RLS tests). No individual owners or calendar estimates have been assigned.

## Constraints

Aim for a functional core MVP in 30–40 minutes followed by rapid UI/docs hardening; this is not a committed estimate. Prioritize low-cost AWS/serverless services, reduce token usage through diff filtering, and avoid Docker.

## Final implementation plan — seven stages

1. **Database foundation:** Supabase schema, sequential migrations, constraints/indexes, RLS policies, pgTAP tests, and migration CI.
2. **Identity and GitHub connection:** Better Auth, GitHub App setup/callback, installation ownership verification, permission sync, repository sync and subscription controls.
3. **Ingestion and analysis pipeline:** signed webhook, idempotency, SQS/DLQ, DynamoDB circuit breaker, Bedrock worker, structured-output validation, budgets, report persistence and version concurrency.
4. **REST API and dashboard:** finalized Route Handlers/Zod contracts, repository/report APIs, Overview/Repositories/Reports/Activity/Account UI, filters, pagination and access tracking.
5. **Email delivery:** decoupled Resend fan-out, account-only recipients, thresholds, per-recipient statuses, retries and failure visibility.
6. **Operations and release engineering:** EventBridge retention and permission jobs, CloudWatch/SNS alarms, isolated environments, GitHub governance and CI/CD, deployment/rollback runbook.
7. **Staging E2E and production launch:** verify real installation→monitor→merge→report→email path, access/RLS, failure recovery, SLO metrics and alerting; then deploy production through SST.

This sequence is the accepted implementation order. No calendar estimates or individual owners have been assigned.

---

# Roadmap

# Roadmap — MergeGuard

## Phase 1 — Production MVP

- GitHub App connect/install and permission-scoped repo listing.
- Enable/disable monitoring with shared webhook lifecycle.
- Verified, idempotent merged-PR ingestion and SQS/Lambda analysis.
- Bedrock structured risk/release report persisted in Supabase.
- Independent Resend delivery with recipient preferences and status.
- Dashboard pages and report filters.
- AWS SST/OpenNext deployment, basic CloudWatch observability.

## Phase 2 — Reliability and operational hardening

- DLQ recovery, bounded backoff, DynamoDB circuit breakers and half-open probes.
- EventBridge retention cleanup and scheduled permission sync.
- SNS/CloudWatch operator alerts.
- Permission-loss/installation-removal handling, audit views, account deletion cascade.
- Security, failure-mode, and load testing.

## Phase 3 — SaaS readiness

- Tune report volume/retention and database scaling for future repo/PR-volume tiers.
- Validate monetization and usage limits.
- Expand product only after MVP usage evidence.

## Notes

No calendar dates or numeric phase targets have been agreed. Phase groupings are a planning proposal derived from confirmed scope.

---

# Testing Strategy

# Testing Strategy — MergeGuard

## Test objectives

Verify security, idempotency, correct permission scoping, durable processing, accurate report state, and separation of analysis from email delivery.

## Critical test areas

- GitHub HMAC signature valid/invalid; invalid returns 401.
- Duplicate `X-GitHub-Delivery` and duplicate `(github_repo_id, pr_number, head_sha)` do not duplicate analysis or email.
- Only merged PR events analyzed; non-merged closed PRs ignored.
- Installation ownership and admin/maintainer permission checks; installation/repository removal deactivates subscriptions correctly.
- Shared repository: single webhook and canonical report; per-user access and merge-time email fan-out behave independently.
- Bedrock structured JSON, all six risk categories, four severity levels, uncertainty, partial skipped-file reporting, bounded retries and failed diagnostics.
- Rate-limit delayed state, SQS visibility/backoff, DLQ and circuit-breaker open/half-open behavior.
- Report commit succeeds even if Resend fails; email retry never reruns analysis; per-recipient statuses correct.
- Notification threshold and email_enabled behavior.
- Retention active/archive/purge boundaries; reads update user-specific access timer.
- User-scoped audit log; access isolation; account deletion re-auth + phrase; shared records and orphaned webhook cleanup.
- Permission sync and installation-removal retention behavior.
- AWS deployment via CLI/IaC; operational alerts for DLQ, circuit breaker, scheduled job failure.

## Test levels

Unit, integration, webhook contract, database constraint/RLS, queue/worker, end-to-end, security, load/reliability, and user acceptance testing.

## Database RLS and report lifecycle tests

- Add automated `pgTAP` database tests and run them in CI using `supabase test db`.
- For every table, test both allowed and denied (zero-row or rejected) access paths under `anon`, `authenticated` (active subscriber, unsubscribed historical viewer, unrelated user), and `service_role`.
- Cover report lifecycle states: active, archived, and purged.

## Final CI test gates and coverage requirements

- CI runs ESLint, TypeScript `tsc --noEmit`, unit/integration tests, `supabase db lint`, `supabase test db` (pgTAP), migration validation, and `next build` before staging or production deployment.
- pgTAP verifies allowed and denied access for every table under `anon`, `authenticated` as active subscriber, unsubscribed historical viewer, and unrelated user, and `service_role`; cover active, archived, and purged report states.
- Test canonical identity and version uniqueness, supersedes chain, concurrent/out-of-order latest-version completion, purge tombstone idempotency, and hard deletion of report/delivery/access rows.
- Test verified no-op acknowledgment for unhandled GitHub event types; applicable webhook 202 only after durable DB+SQS success; 503 on failure.
- Test Bedrock schema rejection/retry, prompt-injection resilience, token/diff budgets, daily repo cap/delayed backoff, and report partial metadata.
- Test cursor pagination stable order, limits, invalid cursor handling, and authorization filtering.
- Test SLO metrics and CloudWatch/SNS alert conditions, isolated environment configuration, SST deploy/rollback compatibility, and full staging E2E path.

---

# Deployment Runbook

# Deployment Runbook — MergeGuard

## Deployment model

Entire application on AWS. SST + OpenNext defines infrastructure in `sst.config.ts`; deploy via `npx sst deploy`. Target zero manual AWS console configuration. Firebase App Hosting is removed.

## Infrastructure

CloudFront + Lambda for Next.js routes; Lambda workers; SQS analysis queue and DLQ; separate email delivery queue/step; EventBridge scheduled permission sync and retention cleanup; DynamoDB circuit-breaker state; Bedrock IAM permissions; SNS + CloudWatch alarms; Supabase Postgres external relational service.

## Configuration and secrets

Use environment configuration for retention and sync:

- `REPORT_ACTIVE_DAYS=30`
- `REPORT_ARCHIVE_DAYS=90`
- `REPORT_PURGE_INACTIVE_DAYS=90`
- `PERMISSION_SYNC_INTERVAL_HOURS=6`
- `OPERATOR_ALERT_EMAIL`
- `ENCRYPTION_KEY` if persisting OAuth tokens.

GitHub App credentials, Supabase credentials, Bedrock/Resend configuration, and AWS settings must be managed securely; exact names and secret provisioning are TBD. Never expose private keys/encryption keys to client code.

## Deployment and operations

CLI-driven infrastructure deployment. CloudWatch logs/metrics and alarms; SNS sends operator email for DLQ messages, circuit breaker opening, and EventBridge scheduled-job failures. Monitor SQS age/depth, retries, Lambda errors/throttles, Bedrock failures, webhook failures, Resend delivery status, and cleanup/sync outcomes.

## Recovery and lifecycle

SQS DLQ for failed analysis; bounded retries/backoff; email retries independently. Account/installation deletion removes orphaned GitHub webhook only when no active subscriptions remain. Scheduled retention cleanup permanently purges reports after inactivity threshold.

## Remaining operational configuration

Before production, set the AWS region, Supabase backup/PITR configuration, secret rotation schedule, and incident-specific escalation contacts. These operational values do not change the accepted environment, CI/CD, rollback, SLO, and alert contracts documented below.

## Final environments, CI/CD, governance, deployment, and recovery

### Environment stages

Use isolated `local`, `staging`, and `production` environments. Each has separate Supabase project, AWS SST stage/resources, GitHub App registration, Resend domain/API keys, and secrets. Secrets are injected through environment-specific secure configuration; never commit secrets or expose server-only credentials to client bundles.

### Repository governance and CI

Maintain `.github/CODEOWNERS`, pull-request and issue templates, and branch protection rules. GitHub Actions workflows must run ESLint, `tsc --noEmit`, unit/integration tests, `supabase db lint`, `supabase test db`, migration validation, and `next build` before staging or production deployment. Production deployment requires the staging gates to pass.

### Deployment

Deploy Next.js/OpenNext, SQS/DLQ, Lambda workers, EventBridge schedules, DynamoDB circuit-breaker state, CloudWatch alarms, and SNS notification wiring through SST (`sst deploy`). No manual production AWS-console configuration. Apply sequential Supabase SQL migrations through Supabase CLI in CI/CD; all changes must be backward-compatible expand/contract migrations.

### Rollback and incident response

Roll back application releases using a prior SST deployment snapshot. Keep schema changes compatible with the current and immediately previous application version; do not assume application rollback reverses database migrations. For queue/worker failures, inspect sanitized CloudWatch metrics and DLQ counts, remediate the cause, then redrive only after the fix. Email delivery retries remain independent from analysis.

### Alert rules

SNS sends CloudWatch alarms to `OPERATOR_ALERT_EMAIL` when DLQ visible messages > 0, a circuit breaker enters OPEN, an EventBridge scheduled job fails, or worker error rate exceeds 5% over 15 minutes. Track webhook acknowledgment p95 < 500 ms, standard-diff report completion p95 < 60 seconds, and dashboard/API availability 99.5%.

### Recommended workflow inventory

- `.github/CODEOWNERS` defines review ownership for application, infrastructure, database migrations, and security-sensitive files.
- `.github/pull_request_template.md` prompts for purpose, behavior change, test evidence, migration/rollback notes, and security/privacy impact.
- `.github/ISSUE_TEMPLATE/` contains bug report and feature request templates.
- `.github/workflows/ci.yml` runs lint, typecheck, tests, database lint/pgTAP, migration validation, and production build on pull requests and pushes.
- `.github/workflows/deploy-staging.yml` deploys only after CI succeeds and uses staging-only credentials.
- `.github/workflows/deploy-production.yml` deploys the approved release after staging validation, with production environment protection/approval.
- Protect the default branch: require pull request review, passing required checks, resolved conversations, and prohibit force pushes/deletion. Require CODEOWNERS review for migrations, IAM/SST, auth, webhook verification, and RLS changes.
- Migration validation must detect non-sequential or incompatible changes and ensure all schema edits are represented by committed SQL migration files.

---

# Architecture Decisions

# Architecture Decisions — MergeGuard

## ADR-001: GitHub App as repository integration

**Status:** Accepted
**Decision:** Use GitHub App installation for granular permissions and centralized webhook delivery, with Better Auth for MergeGuard login.
**Rationale:** Installation-scoped permissions, shared repo webhook, multiple user/install connections. Verify installation ownership with authenticated `GET /user/installations`.

## ADR-002: AWS consolidation with SST/OpenNext

**Status:** Accepted
**Decision:** Deploy full application infrastructure on AWS through SST/OpenNext and `npx sst deploy`; remove Firebase App Hosting.
**Rationale:** Single CLI/IaC workflow, native IAM integration, unified observability/scaling, no cross-cloud secrets duplication. Supabase remains primary relational DB.

## ADR-003: Supabase Postgres as primary relational store

**Status:** Accepted
**Decision:** Use Supabase Postgres for Better Auth sessions and core application records.
**Rationale:** Relational integrity for users, installations, repositories, subscriptions, reports, deliveries, and audit logs.

## ADR-004: Shared canonical repository and report model

**Status:** Accepted
**Decision:** Separate canonical GitHub repositories and PR reports from per-user subscriptions/access/delivery. One canonical report per `(github_repo_id, pr_number, head_sha)`; active subscribers can view shared reports; proactive emails go only to subscribers active at merge time.
**Rationale:** Avoid duplicate diff fetches/Bedrock cost while preserving per-user settings and access lifecycle.

## ADR-005: Durable serverless processing

**Status:** Accepted
**Decision:** Webhook route validates, persists idempotent queued state, and enqueues SQS; Lambda analyzes; report commit triggers independent email delivery. SQS DLQ, bounded backoff, delayed status.
**Rationale:** Reliable recovery and no repeated AI analysis due to email failures.

## ADR-006: Risk report contract

**Status:** Accepted
**Decision:** Six risk categories, Low/Medium/High/Critical, explicit uncertainty, plain-English summary, findings with file/line refs, actions, release notes, and pipeline status.
**Rationale:** High-signal risk triage plus stakeholder-ready communication.

## ADR-007: Report retention and inactivity tracking

**Status:** Accepted
**Decision:** Active 30 days, archived 90 days, purge after 90 days inactive; reads update user-specific access timestamp; EventBridge/Lambda cleanup. Defaults configurable via env.
**Rationale:** Useful active history while controlling storage; shared-report per-user retention is defined in ADR-014 and implemented through the canonical access-link schema in ADR-026.

## ADR-008: Permission and installation lifecycle

**Status:** Accepted
**Decision:** Reactive GitHub event checks plus scheduled permission sync (default 6h). Lost access or removed installation deactivates subscription, logs and emails user, preserves historical read-only access. One webhook exists while active subscriber count >0.
**Rationale:** Enforce least privilege without deleting historical user context.

## ADR-009: User-configurable email thresholds

**Status:** Accepted
**Decision:** Analyze/persist all merged PRs; per-subscription email_enabled and min_risk_level determine Resend notifications. Recipient list defaults to account email; changes affect future analyses only.
**Rationale:** Keep report history complete while controlling inbox volume.

## ADR-010: Secure token and diff handling

**Status:** Accepted
**Decision:** Mint short-lived GitHub installation tokens on demand. If OAuth tokens persist, encrypt at rest with AES-256-GCM using server-only `ENCRYPTION_KEY`. Process raw diffs transiently and discard after analysis.
**Rationale:** Minimize credential and source-code exposure.

## ADR-011: Scoped append-only audit log and deletion

**Status:** Accepted
**Decision:** Record monitoring toggles, recipient changes, installation/repository changes, and account deletion; expose scoped activity view. Account deletion requires fresh re-authentication and typed phrase; hard-delete user data and remove orphaned webhooks while preserving shared data for others.
**Rationale:** Traceability and user control.

## ADR-012: Circuit breakers and operator alerts

**Status:** Accepted
**Decision:** Circuit breakers for GitHub/Bedrock with DynamoDB state and half-open probes. CloudWatch/SNS alerts to `OPERATOR_ALERT_EMAIL` for DLQ, open circuit breaker, and scheduled-job failures.
**Rationale:** Protect concurrency and surface internal failures promptly.

## Decision status

All v1 product, architecture, data, API, security, operational, deployment, testing, and implementation-sequence decisions are accepted and recorded in this PED. Implementation details are specified in the linked discipline pages; no further product-decision round is pending.

## ADR-013: Defense-in-depth authorization and RLS

**Status:** Accepted
**Decision:** Enforce report access in Next.js API routes by verifying Better Auth sessions and active repository subscription/access links, and enable Supabase Postgres RLS on all tables. Revoke default anon/authenticated table access; use user-scoped policies for client/session queries; keep service_role credentials exclusively in server-side AWS Lambda workers.
**Rationale:** Layered authorization limits exposure if an application-level check is missed.

## ADR-014: Shared report visibility and retention

**Status:** Accepted
**Decision:** Every active repository subscriber can view all canonical reports for that repository, including pre-subscription and archived reports, until permanent purge. Purge a shared report only when every linked user's inactivity threshold has expired (maximum linked-user last_accessed_at exceeds the configured threshold), or no user links remain. A view by any linked user keeps the canonical report alive; individual links may expire independently on account deletion.

## ADR-015: Account-only notification recipients

**Status:** Accepted
**Decision:** V1 recipient lists may include only active, registered MergeGuard users. External non-account email addresses are disallowed. New subscribers receive dashboard access to historical reports but no retroactive emails; email notifications apply only to future merges after subscription.

## ADR-016: Live permission checks and bounded report reruns

**Status:** Accepted
**Decision:** Only users with current GitHub admin/maintainer permission may request a manual rerun; verify permission live against GitHub. Reruns create immutable versions linked by supersedes_report_id, increment version, write an audit_logs entry, and notify eligible active subscribers under their risk thresholds. Configure MAX_RERUNS_PER_PR=2, RERUN_COOLDOWN_MINUTES=15, and MAX_RERUNS_PER_USER_DAY=5 (rolling 24 hours). Block reruns while analysis is queued, analyzing, or delayed.

## ADR-017: Configurable Bedrock model and evidence minimization

**Status:** Accepted
**Decision:** Configure BEDROCK_MODEL_ID via environment, default v1 to global.anthropic.claude-haiku-5-5, optionally support BEDROCK_FALLBACK_MODEL_ID, and allow Amazon Nova Lite as a low-cost alternative. Persist finding file paths, line ranges, explanations, and recommended actions only; do not store source excerpts in report payloads or email digests. Risk threshold ordering is Low < Medium < High < Critical; a High threshold sends High/Critical emails while all reports remain analyzed and persisted.

## ADR-018: Sanitized operational logging

**Status:** Accepted
**Decision:** Exclude proprietary repository metadata and PII from CloudWatch logs and SNS/CloudWatch operator alerts by default. Omit PR titles, branch names, commit messages, file paths, diffs, model prompts/responses, and email addresses. Log only internal UUIDs, X-GitHub-Delivery IDs, pipeline statuses, HTTP/AWS error codes, token counts, latency metrics, and sanitized exception types; apply CloudWatch Logs Data Protection masking as a secondary guardrail.

## ADR-019: Immutable report versions and severity-only risk

**Status:** Accepted
**Decision:** Every rerun creates a separate immutable `pr_reports` row (version n+1) linked by `supersedes_report_id` under the canonical repo/PR/head SHA identity. History lists versions newest-first and flags the latest with `is_latest=true`. V1 uses only Low/Medium/High/Critical, without a numeric score. Partial analyses assign risk based on analyzed prioritized files and show a prominent `partial` status plus analyzed/skipped counts and skipped paths.

## ADR-020: Durable webhook acknowledgment and sole v1 API surface

**Status:** Accepted
**Decision:** GitHub webhook returns `202 Accepted` only after the idempotency record is persisted in Supabase and the job is durably enqueued to SQS. If either dependency is unavailable, return `503 Service Unavailable` and rely on GitHub delivery retries; no secondary outbox database. Next.js App Router Route Handlers under `/api/**` are the sole application API in v1; no separate public versioned API yet.

## ADR-021: Scoped historical access after subscription changes

**Status:** Accepted
**Decision:** Active subscribers can view all canonical repository reports, including pre-subscription and archived reports, until purge. After unsubscribe or permission loss, users retain read-only access only to canonical reports already linked to their `user_report_access` records; newly merged PRs create no access links for them. Restore access only after permissions are regained and monitoring is re-enabled; enforce via API authorization and Supabase RLS.

## ADR-022: API response envelope and safe error handling

**Status:** Accepted
**Decision:** Standardize success/error JSON envelopes, stable UPPER_SNAKE_CASE error codes, UUID trace IDs in response headers/bodies/logs, and a mandatory `withApiHandler` wrapper. Validate request input with Zod `safeParse`; map malformed JSON to 400, schema errors to 422, and unexpected failures to sanitized 500/503 responses. Never expose raw provider/database errors, stack traces, SQL, table names, or AWS ARNs. Use explicit outbound request timeouts and shared circuit breakers.

## ADR-023: Canonical PR access links and immutable version chain

**Status:** Accepted
**Decision:** Link `user_report_access` to the canonical PR row, not individual `pr_reports` versions. A linked user can see all existing and future versions; viewing any version updates the canonical access link's `last_accessed_at`. Store canonical identity `(canonical_repo_id, pr_number, head_sha)` on `canonical_prs`. Each immutable `pr_reports` row has unique `(canonical_pr_id, version)`, with versions starting at 1 and `supersedes_report_id` pointing to the immediately preceding version (NULL for version 1).
**Rationale:** Keep access and retention at the canonical PR level while preserving immutable analysis history.

## ADR-024: Monotonic latest-report pointer

**Status:** Accepted
**Decision:** Update `is_latest` transactionally and enforce at most one latest report per canonical PR with a partial unique index on `(canonical_pr_id)` where `is_latest = true`. A completion may become latest only when its version is strictly greater than the currently latest version; out-of-order worker completions must never move the pointer backward.
**Rationale:** Preserve a correct latest pointer under concurrent or delayed worker completion.

## ADR-025: Configurable audit retention and migration discipline

**Status:** Accepted
**Decision:** Set `AUDIT_LOG_RETENTION_DAYS=365` by default, configurable through environment, and purge eligible audit rows through the scheduled EventBridge + Lambda maintenance job. Retain anonymized account-deletion compliance tombstones (redacted user UUID hash and timestamp) for the same period. All Supabase schema, index, function, and RLS changes must be sequential version-controlled SQL files under `supabase/migrations/*.sql`, executed through Supabase CLI in CI/CD; no manual production-dashboard schema edits.

## ADR-026: Canonical PR schema and purge tombstones

**Status:** Accepted
**Decision:** `canonical_prs` enforces unique `(canonical_repo_id, pr_number, head_sha)` and stores `id`, `canonical_repo_id`, `pr_number`, `title`, `html_url`, `base_branch`, `head_branch`, `head_sha`, `author_github_login`, `merged_by_github_login`, `merged_at`, `lifecycle_state` (`active`, `archived`, `purged`), and `created_at`. On purge, hard-delete report versions, deliveries, and access links, but retain a redacted canonical PR tombstone with scrubbed title/author metadata and `lifecycle_state='purged'` to prevent late duplicate webhook redeliveries from recreating purged reports.
**Rationale:** Preserve idempotency without retaining report content or unnecessary PR metadata.

## ADR-027: Webhook event allowlist and no-op acknowledgment

**Status:** Accepted
**Decision:** Process `pull_request` only when `action='closed'` and `merged=true`, plus `installation`, `installation_repositories`, `member`, `team`, and `repository` access/lifecycle events. After signature verification, acknowledge all other GitHub event types with `200 OK` as no-ops. For applicable merged PRs, return 202 only after durable idempotency persistence and SQS enqueue; return 503 if either fails.

## ADR-028: Versioned structured model output and prompt-injection defense

**Status:** Accepted
**Decision:** Require Bedrock structured JSON output validated at runtime against a versioned Zod schema identified by `PROMPT_SCHEMA_VERSION`. Reject malformed output and retry within the bounded SQS/worker policy before marking failed. Treat repository metadata and diffs as untrusted; wrap them in explicit XML data delimiters, instruct the model to ignore instructions in code/comments/PR descriptions, prohibit raw code excerpts in outputs, and constrain findings to valid diff file paths and line ranges.

## ADR-029: Analysis budgets and repository daily cap

**Status:** Accepted
**Decision:** Enforce environment-configurable `MAX_DIFF_BYTES` and `MAX_INPUT_TOKENS_PER_PR` budgets, prioritize critical files, and mark truncated analyses partial. Enforce `MAX_ANALYSES_PER_REPO_DAY=25` by default; defer over-cap merges with backoff as `delayed` and surface dashboard alerts rather than silently dropping work.

## ADR-030: v1 service-level objectives

**Status:** Accepted
**Decision:** Target webhook acknowledgment under 500 ms at p95; merge-to-report completion under 60 seconds at p95 for standard diffs; and 99.5% dashboard/API availability. Instrument these targets with CloudWatch metrics.

## ADR-031: Isolated deployment environments

**Status:** Accepted
**Decision:** Maintain isolated `local`, `staging`, and `production` environments, each with separate Supabase projects, AWS SST stages/resources, GitHub App registrations, Resend domains/keys, and environment secrets.

## ADR-032: CI/CD gates and repository governance

**Status:** Accepted
**Decision:** Maintain `.github/` governance including `CODEOWNERS`, PR/issue templates, and branch protection. CI must pass ESLint, `tsc --noEmit`, unit/integration tests, `supabase db lint`, `supabase test db` pgTAP tests, migration validation, and `next build` before staging or production deployment.

## ADR-033: SST release and backward-compatible database changes

**Status:** Accepted
**Decision:** Deploy Next.js/OpenNext, SQS/DLQ, Lambda workers, EventBridge schedules, DynamoDB circuit-breaker state, and CloudWatch/SNS alarms through SST (`sst deploy`). Roll back application releases using prior SST deployment snapshots. Supabase changes must use backward-compatible expand/contract SQL migrations.

## ADR-034: Operator alarm thresholds

**Status:** Accepted
**Decision:** Route CloudWatch alarms through SNS to `OPERATOR_ALERT_EMAIL` when SQS DLQ visible messages exceed zero, an API circuit breaker transitions to OPEN, an EventBridge scheduled job fails, or worker error rate exceeds 5% over 15 minutes.

## ADR-035: Seven-stage implementation sequence

**Status:** Accepted
**Decision:** Build in this order: (1) Supabase schema, migrations, pgTAP/RLS tests; (2) Better Auth and GitHub App installation/sync; (3) webhook ingestion, SQS/DLQ, circuit breaker, Bedrock worker; (4) report/repository REST APIs and Next.js/shadcn dashboard; (5) decoupled Resend email fan-out and preferences; (6) EventBridge retention/permission jobs, CloudWatch/SNS alarms, and GitHub CI/CD; (7) staging E2E verification and production launch.
