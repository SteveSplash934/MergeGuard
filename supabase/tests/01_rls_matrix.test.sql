BEGIN;
SELECT plan(41);

-- Seed fixtures as postgres/service_role
SET LOCAL ROLE postgres;

INSERT INTO "user" (id, name, email, "emailVerified") VALUES
  ('11111111-1111-4111-8111-111111111111', 'Active Subscriber', 'active@mergeguard.test', true),
  ('22222222-2222-4222-8222-222222222222', 'Historical Viewer', 'hist@mergeguard.test', true),
  ('33333333-3333-4333-8333-333333333333', 'Unrelated User', 'other@mergeguard.test', true);

INSERT INTO "session" (id, "expiresAt", token, "userId") VALUES
  ('aaaa1111-1111-4111-8111-111111111111', now() + interval '1 day', 'tok-active', '11111111-1111-4111-8111-111111111111');

INSERT INTO "account" (id, "accountId", "providerId", "userId") VALUES
  ('bbbb1111-1111-4111-8111-111111111111', 'gh-1', 'github', '11111111-1111-4111-8111-111111111111');

INSERT INTO "verification" (id, identifier, value, "expiresAt") VALUES
  ('cccc1111-1111-4111-8111-111111111111', 'verify-1', 'code', now() + interval '1 hour');

INSERT INTO account_deletion_tombstones (id, user_uuid_hash, purge_after) VALUES
  ('dddd1111-1111-4111-8111-111111111111', 'hash-deleted-user', now() + interval '365 days');

INSERT INTO github_installations (id, github_installation_id, account_login, account_type) VALUES
  ('44444444-4444-4444-8444-444444444444', 9001, 'acme', 'Organization');

INSERT INTO user_github_installations (id, user_id, installation_id) VALUES
  ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444444');

INSERT INTO github_repositories (id, github_repo_id, installation_id, owner, name, full_name, visibility, active_subscriber_count) VALUES
  ('66666666-6666-4666-8666-666666666666', 7001, '44444444-4444-4444-8444-444444444444', 'acme', 'api', 'acme/api', 'private', 1);

INSERT INTO user_repo_subscriptions (id, user_id, canonical_repo_id, enabled, status, email_enabled, min_risk_level) VALUES
  ('77777777-7777-4777-8777-777777777777', '11111111-1111-4111-8111-111111111111', '66666666-6666-4666-8666-666666666666', true, 'active', true, 'Medium'),
  ('77777777-7777-4777-8777-777777777778', '22222222-2222-4222-8222-222222222222', '66666666-6666-4666-8666-666666666666', false, 'inactive', false, 'High');

INSERT INTO subscription_recipients (subscription_id, user_id) VALUES
  ('77777777-7777-4777-8777-777777777777', '11111111-1111-4111-8111-111111111111');

INSERT INTO canonical_prs (id, canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_at, lifecycle_state) VALUES
  ('88888888-8888-4888-8888-888888888881', '66666666-6666-4666-8666-666666666666', 101, 'Active PR', 'https://github.com/acme/api/pull/101', 'main', 'feat/a', 'sha101', 'dev1', now(), 'active'),
  ('88888888-8888-4888-8888-888888888882', '66666666-6666-4666-8666-666666666666', 102, 'Archived PR', 'https://github.com/acme/api/pull/102', 'main', 'feat/b', 'sha102', 'dev1', now() - interval '45 days', 'archived'),
  ('88888888-8888-4888-8888-888888888883', '66666666-6666-4666-8666-666666666666', 103, '[purged]', 'https://github.com/acme/api/pull/103', 'main', 'feat/c', 'sha103', '[purged]', now() - interval '150 days', 'purged');

INSERT INTO pr_reports (id, canonical_pr_id, version, is_latest, status, overall_risk, report_payload) VALUES
  ('99999999-9999-4999-8999-999999999991', '88888888-8888-4888-8888-888888888881', 1, true, 'completed', 'High', '{"overall_risk":"High"}'::jsonb),
  ('99999999-9999-4999-8999-999999999992', '88888888-8888-4888-8888-888888888882', 1, true, 'completed', 'Low', '{"overall_risk":"Low"}'::jsonb);

INSERT INTO user_report_access (user_id, canonical_pr_id) VALUES
  ('22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888882');

INSERT INTO report_deliveries (report_id, recipient_user_id, status) VALUES
  ('99999999-9999-4999-8999-999999999991', '11111111-1111-4111-8111-111111111111', 'sent');

INSERT INTO audit_logs (actor_user_id, canonical_repo_id, action, resource_type, resource_id) VALUES
  ('11111111-1111-4111-8111-111111111111', '66666666-6666-4666-8666-666666666666', 'subscription.enabled', 'repository', '66666666-6666-4666-8666-666666666666');

INSERT INTO webhook_deliveries (github_delivery_id, event_type, action, canonical_pr_id, outcome) VALUES
  ('deliv-101', 'pull_request', 'closed', '88888888-8888-4888-8888-888888888881', 'queued');

-- 1. ANON: must be denied on all tables
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT count(*) FROM "user"', '42501', NULL, 'anon denied on user');
SELECT throws_ok('SELECT count(*) FROM "session"', '42501', NULL, 'anon denied on session');
SELECT throws_ok('SELECT count(*) FROM "account"', '42501', NULL, 'anon denied on account');
SELECT throws_ok('SELECT count(*) FROM verification', '42501', NULL, 'anon denied on verification');
SELECT throws_ok('SELECT count(*) FROM account_deletion_tombstones', '42501', NULL, 'anon denied on tombstones');
SELECT throws_ok('SELECT count(*) FROM github_installations', '42501', NULL, 'anon denied on installations');
SELECT throws_ok('SELECT count(*) FROM user_github_installations', '42501', NULL, 'anon denied on user_installations');
SELECT throws_ok('SELECT count(*) FROM github_repositories', '42501', NULL, 'anon denied on repositories');
SELECT throws_ok('SELECT count(*) FROM user_repo_subscriptions', '42501', NULL, 'anon denied on subscriptions');
SELECT throws_ok('SELECT count(*) FROM subscription_recipients', '42501', NULL, 'anon denied on recipients');
SELECT throws_ok('SELECT count(*) FROM canonical_prs', '42501', NULL, 'anon denied on canonical_prs');
SELECT throws_ok('SELECT count(*) FROM pr_reports', '42501', NULL, 'anon denied on pr_reports');
SELECT throws_ok('SELECT count(*) FROM user_report_access', '42501', NULL, 'anon denied on user_report_access');
SELECT throws_ok('SELECT count(*) FROM report_deliveries', '42501', NULL, 'anon denied on report_deliveries');
SELECT throws_ok('SELECT count(*) FROM audit_logs', '42501', NULL, 'anon denied on audit_logs');
SELECT throws_ok('SELECT count(*) FROM webhook_deliveries', '42501', NULL, 'anon denied on webhook_deliveries');

-- 2. AUTHENTICATED: Active Subscriber
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);

SELECT is((SELECT count(*)::int FROM "user"), 1, 'active subscriber sees own user row');
SELECT is((SELECT count(*)::int FROM github_installations), 1, 'active subscriber sees linked installation');
SELECT is((SELECT count(*)::int FROM github_repositories), 1, 'active subscriber sees linked repository');
SELECT is((SELECT count(*)::int FROM canonical_prs), 2, 'active subscriber sees active+archived PRs, excludes purged');
SELECT is((SELECT count(*)::int FROM pr_reports), 2, 'active subscriber sees reports for active+archived PRs');
SELECT is((SELECT count(*)::int FROM report_deliveries), 1, 'active subscriber sees report deliveries');
SELECT is((SELECT count(*)::int FROM audit_logs), 1, 'active subscriber sees scoped audit logs');
SELECT throws_ok('SELECT count(*) FROM webhook_deliveries', '42501', NULL, 'authenticated denied on webhook_deliveries');
SELECT throws_ok('SELECT count(*) FROM account_deletion_tombstones', '42501', NULL, 'authenticated denied on tombstones');
SELECT throws_ok('DELETE FROM audit_logs', '42501', NULL, 'authenticated cannot delete audit_logs');

-- 3. AUTHENTICATED: Unsubscribed Historical Viewer (can see ONLY linked PR 102, NOT new PR 101)
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);

SELECT is((SELECT count(*)::int FROM canonical_prs), 1, 'historical viewer sees only previously linked canonical PR');
SELECT is((SELECT pr_number FROM canonical_prs LIMIT 1), 102, 'historical viewer sees PR 102 only');
SELECT is((SELECT count(*)::int FROM pr_reports), 1, 'historical viewer sees report for linked PR 102 only');
SELECT is((SELECT count(*)::int FROM audit_logs), 0, 'historical inactive viewer sees 0 repo audit logs');

-- 4. AUTHENTICATED: Unrelated User (sees 0 rows across all domain tables)
SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);

SELECT is((SELECT count(*)::int FROM github_installations), 0, 'unrelated user sees 0 installations');
SELECT is((SELECT count(*)::int FROM github_repositories), 0, 'unrelated user sees 0 repositories');
SELECT is((SELECT count(*)::int FROM user_repo_subscriptions), 0, 'unrelated user sees 0 subscriptions');
SELECT is((SELECT count(*)::int FROM subscription_recipients), 0, 'unrelated user sees 0 recipients');
SELECT is((SELECT count(*)::int FROM canonical_prs), 0, 'unrelated user sees 0 canonical PRs');
SELECT is((SELECT count(*)::int FROM pr_reports), 0, 'unrelated user sees 0 pr_reports');
SELECT is((SELECT count(*)::int FROM report_deliveries), 0, 'unrelated user sees 0 deliveries');
SELECT is((SELECT count(*)::int FROM audit_logs), 0, 'unrelated user sees 0 audit logs');

-- 5. SERVICE_ROLE: Full operational access including purged tombstones & webhook_deliveries
SET LOCAL ROLE service_role;
SELECT is((SELECT count(*)::int FROM canonical_prs), 3, 'service_role sees all 3 canonical PRs including purged');
SELECT is((SELECT count(*)::int FROM webhook_deliveries), 1, 'service_role reads webhook_deliveries');
SELECT is((SELECT count(*)::int FROM account_deletion_tombstones), 1, 'service_role reads account_deletion_tombstones');

SELECT * FROM finish();
ROLLBACK;
