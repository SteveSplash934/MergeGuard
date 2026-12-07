-- Migration 0004: Defense-in-depth RLS lockdown & row-scoped policies (ADR-013, ADR-021, ADR-026)

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- Enable RLS on every application and auth table
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_deletion_tombstones ENABLE ROW LEVEL SECURITY;
ALTER TABLE github_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_github_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE github_repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_repo_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE canonical_prs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pr_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_report_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;

-- Grant narrow table-level privileges to authenticated (RLS enforces row scope)
GRANT SELECT, UPDATE ON "user" TO authenticated;
GRANT SELECT ON "session" TO authenticated;
GRANT SELECT ON "account" TO authenticated;
GRANT SELECT ON github_installations TO authenticated;
GRANT SELECT ON user_github_installations TO authenticated;
GRANT SELECT ON github_repositories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_repo_subscriptions TO authenticated;
GRANT SELECT, INSERT, DELETE ON subscription_recipients TO authenticated;
GRANT SELECT ON canonical_prs TO authenticated;
GRANT SELECT ON pr_reports TO authenticated;
GRANT SELECT, INSERT, UPDATE ON user_report_access TO authenticated;
GRANT SELECT ON report_deliveries TO authenticated;
GRANT SELECT ON audit_logs TO authenticated;

-- Auth tables: strict self-only access
CREATE POLICY user_self_select ON "user"
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY user_self_update ON "user"
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY session_self_select ON "session"
  FOR SELECT TO authenticated
  USING ("userId" = (SELECT auth.uid()));

CREATE POLICY account_self_select ON "account"
  FOR SELECT TO authenticated
  USING ("userId" = (SELECT auth.uid()));

-- Installations & Repositories
CREATE POLICY user_github_installations_self_select ON user_github_installations
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY github_installations_linked_select ON github_installations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_github_installations ugi
      WHERE ugi.installation_id = github_installations.id
        AND ugi.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY github_repositories_scoped_select ON github_repositories
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_github_installations ugi
      WHERE ugi.installation_id = github_repositories.installation_id
        AND ugi.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM user_repo_subscriptions urs
      WHERE urs.canonical_repo_id = github_repositories.id
        AND urs.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM canonical_prs cp
      JOIN user_report_access ura ON ura.canonical_pr_id = cp.id
      WHERE cp.canonical_repo_id = github_repositories.id
        AND cp.lifecycle_state <> 'purged'
        AND ura.user_id = (SELECT auth.uid())
    )
  );

-- Subscriptions & Recipients
CREATE POLICY user_repo_subscriptions_self_all ON user_repo_subscriptions
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY subscription_recipients_owner_all ON subscription_recipients
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_repo_subscriptions urs
      WHERE urs.id = subscription_recipients.subscription_id
        AND urs.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_repo_subscriptions urs
      WHERE urs.id = subscription_recipients.subscription_id
        AND urs.user_id = (SELECT auth.uid())
    )
  );

-- Canonical PRs & Reports (ADR-014, ADR-021, ADR-026)
CREATE POLICY canonical_prs_scoped_select ON canonical_prs
  FOR SELECT TO authenticated
  USING (
    lifecycle_state <> 'purged'
    AND (
      EXISTS (
        SELECT 1 FROM user_repo_subscriptions urs
        WHERE urs.canonical_repo_id = canonical_prs.canonical_repo_id
          AND urs.user_id = (SELECT auth.uid())
          AND urs.enabled = true
          AND urs.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM user_report_access ura
        WHERE ura.canonical_pr_id = canonical_prs.id
          AND ura.user_id = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY pr_reports_scoped_select ON pr_reports
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM canonical_prs cp
      WHERE cp.id = pr_reports.canonical_pr_id
        AND cp.lifecycle_state <> 'purged'
        AND (
          EXISTS (
            SELECT 1 FROM user_repo_subscriptions urs
            WHERE urs.canonical_repo_id = cp.canonical_repo_id
              AND urs.user_id = (SELECT auth.uid())
              AND urs.enabled = true
              AND urs.status = 'active'
          )
          OR EXISTS (
            SELECT 1 FROM user_report_access ura
            WHERE ura.canonical_pr_id = cp.id
              AND ura.user_id = (SELECT auth.uid())
          )
        )
    )
  );

-- Non-recursive SECURITY DEFINER helper to check canonical_prs lifecycle without RLS cycle
CREATE OR REPLACE FUNCTION public.is_canonical_pr_not_purged(p_pr_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM canonical_prs
    WHERE id = p_pr_id AND lifecycle_state <> 'purged'
  );
$$;

REVOKE ALL ON FUNCTION public.is_canonical_pr_not_purged(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_canonical_pr_not_purged(UUID) TO authenticated, service_role;

-- User Report Access
CREATE POLICY user_report_access_self_select ON user_report_access
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND public.is_canonical_pr_not_purged(canonical_pr_id)
  );

CREATE POLICY user_report_access_self_insert ON user_report_access
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM canonical_prs cp
      JOIN user_repo_subscriptions urs ON urs.canonical_repo_id = cp.canonical_repo_id
      WHERE cp.id = user_report_access.canonical_pr_id
        AND cp.lifecycle_state <> 'purged'
        AND urs.user_id = (SELECT auth.uid())
        AND urs.enabled = true
        AND urs.status = 'active'
    )
  );

CREATE POLICY user_report_access_self_update ON user_report_access
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- Report Deliveries
CREATE POLICY report_deliveries_scoped_select ON report_deliveries
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM pr_reports pr
      JOIN canonical_prs cp ON cp.id = pr.canonical_pr_id
      JOIN user_repo_subscriptions urs ON urs.canonical_repo_id = cp.canonical_repo_id
      WHERE pr.id = report_deliveries.report_id
        AND cp.lifecycle_state <> 'purged'
        AND urs.user_id = (SELECT auth.uid())
        AND urs.enabled = true
        AND urs.status = 'active'
    )
  );

-- Audit Logs (append-only; scoped SELECT only)
CREATE POLICY audit_logs_scoped_select ON audit_logs
  FOR SELECT TO authenticated
  USING (
    actor_user_id = (SELECT auth.uid())
    OR (
      canonical_repo_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM user_repo_subscriptions urs
        WHERE urs.canonical_repo_id = audit_logs.canonical_repo_id
          AND urs.user_id = (SELECT auth.uid())
          AND urs.enabled = true
          AND urs.status = 'active'
      )
    )
  );

-- webhook_deliveries, account_deletion_tombstones, verification: NO policies for anon/authenticated (service_role only)
