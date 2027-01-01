-- ============================================================
-- AI auto-reply escalation: role-based human handoff notifications
-- ============================================================

-- 1. profiles: phone number + department for routing escalations
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS phone_number TEXT,
  ADD COLUMN IF NOT EXISTS department TEXT;

COMMENT ON COLUMN profiles.phone_number IS
  'WhatsApp-enabled phone number (E.164) for AI escalation alerts.';
COMMENT ON COLUMN profiles.department IS
  'Staff specialty/department (e.g. sound engineering, booking, management) for role-based escalation routing.';

-- 2. ai_configs: escalation configuration
ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS escalation_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_managers BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_assistant_managers BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS escalation_roles JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN ai_configs.escalation_enabled IS
  'When true, AI auto-reply handoffs also send a WhatsApp alert to the assignee and/or managers.';
COMMENT ON COLUMN ai_configs.notify_managers IS
  'When true, every admin/owner gets a WhatsApp alert on any AI escalation.';
COMMENT ON COLUMN ai_configs.notify_assistant_managers IS
  'When true, assistant managers (admin role) get alerts too — same as managers in this role model.';
COMMENT ON COLUMN ai_configs.escalation_roles IS
  'Array of account roles that receive escalation alerts by department match. e.g. ["agent"] routes to agents in the matching department.';

-- 3. conversations: escalation tracking
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_escalation_needed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_escalation_reason TEXT,
  ADD COLUMN IF NOT EXISTS ai_escalation_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_escalation_to_user_id UUID REFERENCES auth.users(id);

CREATE INDEX IF NOT EXISTS idx_conversations_ai_escalation_needed
  ON conversations(ai_escalation_needed) WHERE ai_escalation_needed = true;

-- 4. RLS for new columns (profiles already has RLS; new columns inherit)
--    conversations inherits existing RLS (account-scoped via user_id/contact_id).
