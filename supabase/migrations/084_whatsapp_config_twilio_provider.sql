-- ============================================================
-- whatsapp_config: add Twilio as a second WhatsApp provider
--
-- Adds a `provider` column ('meta' | 'twilio') and Twilio-specific
-- columns so an account can configure Meta and/or Twilio
-- independently and select which one is active for outbound sends.
--
-- The existing UNIQUE(account_id) constraint becomes
-- UNIQUE(account_id, provider), allowing one Meta and one Twilio
-- row per account. Historical Meta rows keep provider='meta'.
--
-- Twilio credentials are encrypted at rest with the same
-- ENCRYPTION_KEYS / ENCRYPTION_KEY mechanism as Meta access tokens.
-- ============================================================

-- 1. Add provider column. Existing rows default to 'meta' so nothing
-- changes for current Meta users.
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'meta'
  CHECK (provider IN ('meta', 'twilio'));

-- 2. Twilio-specific columns (all nullable; Meta rows leave them null).
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS account_sid TEXT,
  ADD COLUMN IF NOT EXISTS auth_token TEXT,
  ADD COLUMN IF NOT EXISTS from_number TEXT,
  ADD COLUMN IF NOT EXISTS messaging_service_sid TEXT,
  ADD COLUMN IF NOT EXISTS environment TEXT CHECK (environment IN ('sandbox', 'production'));

-- 3. Make Meta-only columns nullable so a Twilio-only row can exist
--    without them. Existing Meta rows keep their values.
ALTER TABLE whatsapp_config
  ALTER COLUMN phone_number_id DROP NOT NULL,
  ALTER COLUMN waba_id DROP NOT NULL,
  ALTER COLUMN access_token DROP NOT NULL;

-- 4. Replace the UNIQUE(account_id) constraint with
--    UNIQUE(account_id, provider). This allows one Meta and one
--    Twilio row per account.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'whatsapp_config_account_id_key'
      AND conrelid = 'whatsapp_config'::regclass
  ) THEN
    ALTER TABLE whatsapp_config
      DROP CONSTRAINT whatsapp_config_account_id_key;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'whatsapp_config_account_id_provider_key'
      AND conrelid = 'whatsapp_config'::regclass
  ) THEN
    ALTER TABLE whatsapp_config
      ADD CONSTRAINT whatsapp_config_account_id_provider_key
      UNIQUE (account_id, provider);
  END IF;
END $$;

-- 5. Index for provider-scoped lookups.
CREATE INDEX IF NOT EXISTS idx_whatsapp_config_account_provider
  ON whatsapp_config(account_id, provider);

-- 6. Comment documenting the new column semantics.
COMMENT ON COLUMN whatsapp_config.provider IS
  'WhatsApp provider: meta (Cloud API) or twilio.';
COMMENT ON COLUMN whatsapp_config.account_sid IS
  'Twilio Account SID (encrypted at rest).';
COMMENT ON COLUMN whatsapp_config.auth_token IS
  'Twilio Auth Token (encrypted at rest).';
COMMENT ON COLUMN whatsapp_config.from_number IS
  'Twilio WhatsApp sender number, e.g. whatsapp:+14155550123.';
COMMENT ON COLUMN whatsapp_config.messaging_service_sid IS
  'Optional Twilio Messaging Service SID.';
COMMENT ON COLUMN whatsapp_config.environment IS
  'Twilio environment: sandbox or production.';
