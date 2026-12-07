BEGIN;
SELECT plan(8);

SET LOCAL ROLE service_role;

INSERT INTO "user" (id, name, email, "emailVerified") VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'User One', 'u1@mergeguard.test', true),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'User Two', 'u2@mergeguard.test', true);

INSERT INTO github_installations (id, github_installation_id, account_login, account_type) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 5001, 'org1', 'Organization');

INSERT INTO github_repositories (id, github_repo_id, installation_id, owner, name, full_name, visibility, active_subscriber_count) VALUES
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 6001, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'org1', 'svc', 'org1/svc', 'private', 1);

INSERT INTO user_repo_subscriptions (id, user_id, canonical_repo_id, enabled, status) VALUES
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', true, 'active');

INSERT INTO subscription_recipients (subscription_id, user_id) VALUES
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');

INSERT INTO canonical_prs (id, canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_at) VALUES
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 42, 'Upgrade Auth', 'https://github.com/org1/svc/pull/42', 'main', 'feat/auth', 'deadbeef', 'u1', now());

-- Unique canonical PR identity guard
SELECT throws_ok(
  $$INSERT INTO canonical_prs (canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_at)
    VALUES ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 42, 'Dup', 'https://github.com/org1/svc/pull/42', 'main', 'feat/auth', 'deadbeef', 'u1', now())$$,
  '23505', NULL, 'canonical_prs enforces unique (canonical_repo_id, pr_number, head_sha)'
);

-- Version 1 & Version 2 queued
INSERT INTO pr_reports (id, canonical_pr_id, version, is_latest, supersedes_report_id, status) VALUES
  ('ffffffff-ffff-4fff-8fff-fffffffffff1', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 1, false, NULL, 'queued'),
  ('ffffffff-ffff-4fff-8fff-fffffffffff2', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 2, false, 'ffffffff-ffff-4fff-8fff-fffffffffff1', 'queued');

-- Out-of-order completion: v2 completes first -> becomes latest
SELECT is(
  public.complete_report_and_promote_latest(
    'ffffffff-ffff-4fff-8fff-fffffffffff2', 'completed', 'Medium', '{"v":2}'::jsonb, NULL, 'claude', 'v1', 100, 50
  ),
  true,
  'v2 completion promotes v2 to is_latest=true'
);

-- Delayed v1 completes AFTER v2 -> MUST NOT regress is_latest!
SELECT is(
  public.complete_report_and_promote_latest(
    'ffffffff-ffff-4fff-8fff-fffffffffff1', 'completed', 'High', '{"v":1}'::jsonb, NULL, 'claude', 'v1', 100, 50
  ),
  false,
  'delayed v1 completion returns false and does not regress is_latest'
);

SELECT is(
  (SELECT version FROM pr_reports WHERE canonical_pr_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1' AND is_latest = true),
  2,
  'v2 remains the sole latest report'
);

-- Partial unique index rejects two is_latest = true rows
SELECT throws_ok(
  $$INSERT INTO pr_reports (canonical_pr_id, version, is_latest, supersedes_report_id, status, overall_risk)
    VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 3, true, 'ffffffff-ffff-4fff-8fff-fffffffffff2', 'completed', 'Low')$$,
  '23505', NULL, 'partial unique index prevents >1 is_latest=true per canonical_pr_id'
);

-- Deleting user2 cascades out of subscription_recipients without affecting user1
DELETE FROM "user" WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
SELECT is((SELECT count(*)::int FROM subscription_recipients WHERE subscription_id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'), 1, 'subscription_recipients ON DELETE CASCADE removes deleted user only');

-- Purged tombstone blocks duplicate webhook recreation while wiping report rows
DELETE FROM pr_reports WHERE canonical_pr_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
UPDATE canonical_prs SET title = '[purged]', author_github_login = '[purged]', lifecycle_state = 'purged'
WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';

SELECT is((SELECT count(*)::int FROM pr_reports WHERE canonical_pr_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1'), 0, 'purged PR has 0 report rows');
SELECT throws_ok(
  $$INSERT INTO canonical_prs (canonical_repo_id, pr_number, title, html_url, base_branch, head_branch, head_sha, author_github_login, merged_at)
    VALUES ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 42, 'Redelivered', 'https://github.com/org1/svc/pull/42', 'main', 'feat/auth', 'deadbeef', 'u1', now())$$,
  '23505', NULL, 'purged tombstone prevents duplicate canonical PR recreation'
);

SELECT * FROM finish();
ROLLBACK;
