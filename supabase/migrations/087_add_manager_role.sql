-- ============================================================
-- Add "manager" account role between admin and agent
-- ============================================================

-- Postgres enums can't be altered in place easily, so we:
-- 1. Create a new enum with the additional value
-- 2. Update the profiles table column to use it
-- 3. Cast existing data
-- 4. Drop the old enum

-- New enum including "manager"
CREATE TYPE account_role_enum_new AS ENUM ('owner', 'admin', 'manager', 'agent', 'viewer');

-- Update profiles table to use the new enum
ALTER TABLE profiles
  ALTER COLUMN account_role TYPE account_role_enum_new
  USING account_role::text::account_role_enum_new;

-- Update any other tables/columns that reference the enum
-- (e.g., account_invitations role column if it uses the enum)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'account_invitations' AND column_name = 'role'
      AND data_type = 'USER-DEFINED'
      AND udt_name = 'account_role_enum'
  ) THEN
    ALTER TABLE account_invitations
      ALTER COLUMN role TYPE account_role_enum_new
      USING role::text::account_role_enum_new;
  END IF;
END $$;

-- Drop the old enum
DROP TYPE account_role_enum;

-- Rename the new enum to the original name
ALTER TYPE account_role_enum_new RENAME TO account_role_enum;

-- Update comments
COMMENT ON COLUMN profiles.account_role IS
  'Account role: owner, admin, manager, agent, or viewer. Manager sits between admin and agent in privilege hierarchy.';
