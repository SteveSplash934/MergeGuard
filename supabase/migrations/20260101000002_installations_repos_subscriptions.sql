-- Migration 0002: GitHub installations, canonical repositories, subscriptions & recipients (ADR-001, ADR-004, ADR-015)

CREATE TABLE IF NOT EXISTS github_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  github_installation_id BIGINT NOT NULL UNIQUE,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_github_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  installation_id UUID NOT NULL REFERENCES github_installations(id) ON DELETE CASCADE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, installation_id)
);

CREATE TABLE IF NOT EXISTS github_repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  github_repo_id BIGINT NOT NULL UNIQUE,
  installation_id UUID NOT NULL REFERENCES github_installations(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT NOT NULL,
  visibility TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  last_synced_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  webhook_id BIGINT,
  webhook_active BOOLEAN NOT NULL DEFAULT false,
  active_subscriber_count INTEGER NOT NULL DEFAULT 0 CHECK (active_subscriber_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_repo_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  canonical_repo_id UUID NOT NULL REFERENCES github_repositories(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'permission_lost', 'installation_removed')),
  email_enabled BOOLEAN NOT NULL DEFAULT true,
  min_risk_level TEXT NOT NULL DEFAULT 'Medium' CHECK (min_risk_level IN ('Low', 'Medium', 'High', 'Critical')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, canonical_repo_id)
);

-- ADR-015: Registered active MergeGuard users only; ON DELETE CASCADE removes links on account deletion
CREATE TABLE IF NOT EXISTS subscription_recipients (
  subscription_id UUID NOT NULL REFERENCES user_repo_subscriptions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_github_installations_user ON user_github_installations(user_id);
CREATE INDEX IF NOT EXISTS idx_github_repositories_installation ON github_repositories(installation_id);
CREATE INDEX IF NOT EXISTS idx_user_repo_subscriptions_user ON user_repo_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_repo_subscriptions_repo_active
  ON user_repo_subscriptions(canonical_repo_id)
  WHERE enabled = true AND status = 'active';
CREATE INDEX IF NOT EXISTS idx_subscription_recipients_user ON subscription_recipients(user_id);
