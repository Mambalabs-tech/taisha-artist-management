-- ============================================================
-- 077 — Slack integration: connections, channel mapping,
--        delivery idempotency/retries, OAuth state, and user
--        mapping. Additive only; depends on the 071 artist
--        workspace bundle for the referenced artist tables.
--
-- Bot tokens are AES-256-GCM encrypted at rest using the app
-- keyring (`@/lib/whatsapp/encryption`) and are never granted
-- to `anon` or `authenticated` at the column level. All Slack
-- API traffic is server-only via `service_role`.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.slack_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES public.accounts(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL,
  team_name TEXT,
  app_id TEXT,
  bot_user_id TEXT,
  bot_token TEXT NOT NULL,
  scopes TEXT[] NOT NULL DEFAULT '{}'::text[],
  ai_assistant_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'disconnected', 'revoked', 'error')),
  installed_by_user_id UUID,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slack_connections_installer_account_fkey
    FOREIGN KEY (account_id, installed_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS slack_connections_team_id_idx
  ON public.slack_connections(team_id);

CREATE TABLE IF NOT EXISTS public.slack_channel_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  channel_name TEXT,
  channel_type TEXT NOT NULL DEFAULT 'channel'
    CHECK (channel_type IN ('channel', 'group', 'im', 'mpim')),
  event_types TEXT[] NOT NULL DEFAULT '{}'::text[],
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slack_channel_mappings_account_channel_key UNIQUE (account_id, channel_id),
  CONSTRAINT slack_channel_mappings_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS slack_channel_mappings_account_idx
  ON public.slack_channel_mappings(account_id)
  WHERE is_active;

-- One row per (account, event_key) is the idempotency boundary for
-- outbound Slack notifications. Retry attempts update the same row.
CREATE TABLE IF NOT EXISTS public.slack_event_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  channel_id TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  slack_ts TEXT,
  next_retry_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slack_event_deliveries_account_event_key UNIQUE (account_id, event_key)
);

CREATE INDEX IF NOT EXISTS slack_event_deliveries_retry_idx
  ON public.slack_event_deliveries(next_retry_at)
  WHERE status IN ('pending', 'failed');

-- Inbound Slack event_id dedupe and slash-command / interaction audit.
CREATE TABLE IF NOT EXISTS public.slack_inbound_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  account_id UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'received',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slack_inbound_events_team_event_key UNIQUE (team_id, event_id)
);

CREATE INDEX IF NOT EXISTS slack_inbound_events_account_idx
  ON public.slack_inbound_events(account_id, received_at DESC);

-- Single-use OAuth state, bound to the initiating account and user.
CREATE TABLE IF NOT EXISTS public.slack_oauth_states (
  state TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redirect_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS slack_oauth_states_expires_idx
  ON public.slack_oauth_states(expires_at);

-- Explicit Slack-member -> workspace-member mapping. Slack identities
-- never imply workspace membership or write rights on their own.
CREATE TABLE IF NOT EXISTS public.slack_user_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  slack_user_id TEXT NOT NULL,
  user_id UUID NOT NULL,
  display_name TEXT,
  created_by_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT slack_user_mappings_account_slack_user_key UNIQUE (account_id, slack_user_id),
  CONSTRAINT slack_user_mappings_account_user_key UNIQUE (account_id, user_id),
  CONSTRAINT slack_user_mappings_user_account_fkey
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT slack_user_mappings_creator_account_fkey
    FOREIGN KEY (account_id, created_by_user_id)
    REFERENCES public.profiles(account_id, user_id)
    ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS slack_user_mappings_account_idx
  ON public.slack_user_mappings(account_id);

-- ============================================================
-- Row level security
-- ============================================================
ALTER TABLE public.slack_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slack_channel_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slack_event_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slack_inbound_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slack_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slack_user_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS slack_connections_select ON public.slack_connections;
CREATE POLICY slack_connections_select ON public.slack_connections FOR SELECT
  USING (public.is_account_member(account_id));

DROP POLICY IF EXISTS slack_connections_insert ON public.slack_connections;
CREATE POLICY slack_connections_insert ON public.slack_connections FOR INSERT
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_connections_update ON public.slack_connections;
CREATE POLICY slack_connections_update ON public.slack_connections FOR UPDATE
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_connections_delete ON public.slack_connections;
CREATE POLICY slack_connections_delete ON public.slack_connections FOR DELETE
  USING (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_channel_mappings_select ON public.slack_channel_mappings;
CREATE POLICY slack_channel_mappings_select ON public.slack_channel_mappings FOR SELECT
  USING (public.is_account_member(account_id));

DROP POLICY IF EXISTS slack_channel_mappings_insert ON public.slack_channel_mappings;
CREATE POLICY slack_channel_mappings_insert ON public.slack_channel_mappings FOR INSERT
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_channel_mappings_update ON public.slack_channel_mappings;
CREATE POLICY slack_channel_mappings_update ON public.slack_channel_mappings FOR UPDATE
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_channel_mappings_delete ON public.slack_channel_mappings;
CREATE POLICY slack_channel_mappings_delete ON public.slack_channel_mappings FOR DELETE
  USING (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_event_deliveries_select ON public.slack_event_deliveries;
CREATE POLICY slack_event_deliveries_select ON public.slack_event_deliveries FOR SELECT
  USING (public.is_account_member(account_id));

DROP POLICY IF EXISTS slack_user_mappings_select ON public.slack_user_mappings;
CREATE POLICY slack_user_mappings_select ON public.slack_user_mappings FOR SELECT
  USING (public.is_account_member(account_id));

DROP POLICY IF EXISTS slack_user_mappings_insert ON public.slack_user_mappings;
CREATE POLICY slack_user_mappings_insert ON public.slack_user_mappings FOR INSERT
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_user_mappings_update ON public.slack_user_mappings;
CREATE POLICY slack_user_mappings_update ON public.slack_user_mappings FOR UPDATE
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS slack_user_mappings_delete ON public.slack_user_mappings;
CREATE POLICY slack_user_mappings_delete ON public.slack_user_mappings FOR DELETE
  USING (public.is_account_member(account_id, 'admin'));

-- Inbound event log and OAuth state table are server-only.

-- ============================================================
-- Column-level grants. Migration 064 grants broad CRUD to
-- authenticated plus default privileges for new tables, so
-- revoke first and re-apply only the intended privileges.
-- `slack_connections.bot_token` is intentionally excluded
-- from every client grant.
-- ============================================================
REVOKE ALL ON
  public.slack_connections,
  public.slack_channel_mappings,
  public.slack_event_deliveries,
  public.slack_inbound_events,
  public.slack_oauth_states,
  public.slack_user_mappings
FROM anon, authenticated;

GRANT SELECT (
  id, account_id, team_id, team_name, app_id, bot_user_id, scopes,
  ai_assistant_enabled, notifications_enabled, status,
  installed_by_user_id, connected_at, last_sync_at, last_error,
  created_at, updated_at
), INSERT (
  ai_assistant_enabled, notifications_enabled
), UPDATE (
  ai_assistant_enabled, notifications_enabled
), DELETE ON public.slack_connections TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.slack_channel_mappings TO authenticated;
REVOKE UPDATE (account_id, channel_id, created_by_user_id, created_at)
  ON public.slack_channel_mappings FROM authenticated;

GRANT SELECT ON public.slack_event_deliveries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.slack_user_mappings TO authenticated;
REVOKE UPDATE (account_id, slack_user_id, user_id, created_at)
  ON public.slack_user_mappings FROM authenticated;

GRANT ALL ON
  public.slack_connections,
  public.slack_channel_mappings,
  public.slack_event_deliveries,
  public.slack_inbound_events,
  public.slack_oauth_states,
  public.slack_user_mappings
TO service_role;
