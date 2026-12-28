-- ============================================================
-- 085: Persisted active WhatsApp provider + single-active invariant
--
-- Migration 084 allows one Meta row and one Twilio row per account.
-- This adds `is_active` so outbound sends and the settings UI have a
-- deterministic active provider, and enforces that at most one row per
-- account is active. A trigger keeps the invariant regardless of which
-- code path writes the rows.
-- ============================================================

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT false;

-- Backfill: choose one active row per account. Prefer a connected row,
-- then the most recently updated, breaking ties in favour of Meta so
-- existing Meta-only accounts keep their behaviour.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY account_id
      ORDER BY
        (status = 'connected') DESC,
        updated_at DESC NULLS LAST,
        CASE WHEN provider = 'meta' THEN 0 ELSE 1 END,
        id
    ) AS rn
  FROM whatsapp_config
)
UPDATE whatsapp_config w
SET is_active = true
FROM ranked r
WHERE w.id = r.id
  AND r.rn = 1
  AND NOT EXISTS (
    SELECT 1
    FROM whatsapp_config a
    WHERE a.account_id = w.account_id
      AND a.is_active = true
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_config_one_active_per_account
  ON whatsapp_config (account_id)
  WHERE is_active = true;

-- When a row is made active, deactivate every other row for the same
-- account first. Runs BEFORE the row is written so the partial unique
-- index is never violated.
CREATE OR REPLACE FUNCTION whatsapp_config_enforce_single_active()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.is_active THEN
    UPDATE whatsapp_config
    SET is_active = false
    WHERE account_id = NEW.account_id
      AND id <> NEW.id
      AND is_active = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_whatsapp_config_single_active ON whatsapp_config;
CREATE TRIGGER trg_whatsapp_config_single_active
  BEFORE INSERT OR UPDATE OF is_active ON whatsapp_config
  FOR EACH ROW
  EXECUTE FUNCTION whatsapp_config_enforce_single_active();

-- If the active row is deleted, promote the best remaining row so an
-- account with a second configured provider stays usable.
CREATE OR REPLACE FUNCTION whatsapp_config_promote_after_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.is_active THEN
    UPDATE whatsapp_config
    SET is_active = true
    WHERE id = (
      SELECT id
      FROM whatsapp_config
      WHERE account_id = OLD.account_id
      ORDER BY
        (status = 'connected') DESC,
        updated_at DESC NULLS LAST,
        CASE WHEN provider = 'meta' THEN 0 ELSE 1 END,
        id
      LIMIT 1
    );
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_whatsapp_config_promote_on_delete ON whatsapp_config;
CREATE TRIGGER trg_whatsapp_config_promote_on_delete
  AFTER DELETE ON whatsapp_config
  FOR EACH ROW
  EXECUTE FUNCTION whatsapp_config_promote_after_delete();

COMMENT ON COLUMN whatsapp_config.is_active IS
  'Exactly one active WhatsApp provider row per account; drives outbound sends.';
