-- Migration 0003: Canonical PRs, immutable PR reports, access links, deliveries, audit logs & webhooks
-- Honors ADR-019, ADR-023, ADR-024, ADR-025, ADR-026

CREATE TABLE IF NOT EXISTS canonical_prs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_repo_id UUID NOT NULL REFERENCES github_repositories(id) ON DELETE CASCADE,
  pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  html_url TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  head_branch TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  author_github_login TEXT NOT NULL,
  merged_by_github_login TEXT,
  merged_at TIMESTAMPTZ NOT NULL,
  lifecycle_state TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle_state IN ('active', 'archived', 'purged')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (canonical_repo_id, pr_number, head_sha)
);

CREATE TABLE IF NOT EXISTS pr_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_pr_id UUID NOT NULL REFERENCES canonical_prs(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  is_latest BOOLEAN NOT NULL DEFAULT false,
  supersedes_report_id UUID REFERENCES pr_reports(id),
  triggered_by_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'analyzing', 'delayed', 'completed', 'partial', 'failed')),
  overall_risk TEXT CHECK (overall_risk IN ('Low', 'Medium', 'High', 'Critical')),
  report_payload JSONB,
  partial_metadata JSONB,
  model_id TEXT,
  prompt_version TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  error_code TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (canonical_pr_id, version),
  CHECK (
    (status IN ('completed', 'partial') AND overall_risk IS NOT NULL)
    OR (status NOT IN ('completed', 'partial') AND overall_risk IS NULL)
  ),
  CHECK (
    (version = 1 AND supersedes_report_id IS NULL)
    OR (version > 1 AND supersedes_report_id IS NOT NULL)
  )
);

-- ADR-024: At most one latest report per canonical PR
CREATE UNIQUE INDEX IF NOT EXISTS idx_pr_reports_one_latest
  ON pr_reports (canonical_pr_id)
  WHERE is_latest = true;

-- ADR-023: Canonical PR level access links (not per version)
CREATE TABLE IF NOT EXISTS user_report_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  canonical_pr_id UUID NOT NULL REFERENCES canonical_prs(id) ON DELETE CASCADE,
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, canonical_pr_id)
);

CREATE TABLE IF NOT EXISTS report_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES pr_reports(id) ON DELETE CASCADE,
  recipient_user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error_code TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (report_id, recipient_user_id)
);

-- ADR-011 & ADR-025: Scoped append-only audit log
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES "user"(id) ON DELETE SET NULL,
  canonical_repo_id UUID REFERENCES github_repositories(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  github_delivery_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  action TEXT,
  canonical_pr_id UUID REFERENCES canonical_prs(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Keyset pagination & filter indexes (API Spec)
CREATE INDEX IF NOT EXISTS idx_canonical_prs_repo_lifecycle ON canonical_prs(canonical_repo_id, lifecycle_state);
CREATE INDEX IF NOT EXISTS idx_pr_reports_keyset ON pr_reports(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_pr_reports_status_risk ON pr_reports(status, overall_risk);
CREATE INDEX IF NOT EXISTS idx_pr_reports_user_triggered ON pr_reports(triggered_by_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_report_access_pr ON user_report_access(canonical_pr_id, last_accessed_at);
CREATE INDEX IF NOT EXISTS idx_report_deliveries_report ON report_deliveries(report_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_keyset ON audit_logs(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_repo ON audit_logs(canonical_repo_id, created_at DESC);

-- ADR-024: Monotonic latest-report pointer promotion transaction
CREATE OR REPLACE FUNCTION public.complete_report_and_promote_latest(
  p_report_id UUID,
  p_status TEXT,
  p_overall_risk TEXT,
  p_report_payload JSONB,
  p_partial_metadata JSONB,
  p_model_id TEXT,
  p_prompt_version TEXT,
  p_input_tokens INTEGER,
  p_output_tokens INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_canonical_pr_id UUID;
  v_version INTEGER;
  v_current_latest_version INTEGER;
  v_should_promote BOOLEAN;
BEGIN
  SELECT canonical_pr_id, version
  INTO v_canonical_pr_id, v_version
  FROM pr_reports
  WHERE id = p_report_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report % not found', p_report_id;
  END IF;

  -- Serialize concurrent completions for the same canonical PR
  PERFORM 1 FROM canonical_prs WHERE id = v_canonical_pr_id FOR UPDATE;

  SELECT COALESCE(MAX(version), 0)
  INTO v_current_latest_version
  FROM pr_reports
  WHERE canonical_pr_id = v_canonical_pr_id
    AND is_latest = true;

  v_should_promote := (v_version > v_current_latest_version);

  IF v_should_promote THEN
    UPDATE pr_reports
    SET is_latest = false
    WHERE canonical_pr_id = v_canonical_pr_id
      AND is_latest = true
      AND id <> p_report_id;
  END IF;

  UPDATE pr_reports
  SET status = p_status,
      overall_risk = p_overall_risk,
      report_payload = p_report_payload,
      partial_metadata = p_partial_metadata,
      model_id = p_model_id,
      prompt_version = p_prompt_version,
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      completed_at = now(),
      is_latest = CASE WHEN v_should_promote THEN true ELSE is_latest END
  WHERE id = p_report_id;

  RETURN v_should_promote;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_report_and_promote_latest(UUID, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_report_and_promote_latest(UUID, TEXT, TEXT, JSONB, JSONB, TEXT, TEXT, INTEGER, INTEGER)
  TO service_role;
