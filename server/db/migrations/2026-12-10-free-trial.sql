
-- ---- Free trial: guest accounts (role 'guest') + what each guest has tried ----
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check' AND pg_get_constraintdef(oid) LIKE '%guest%') THEN
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'assistant', 'student', 'guest'));
  END IF;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_ip TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS was_guest BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_guest ON users(role, created_at) WHERE role = 'guest';
CREATE TABLE IF NOT EXISTS trial_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, area, ref)
);
ALTER TABLE trial_usage ENABLE ROW LEVEL SECURITY;
