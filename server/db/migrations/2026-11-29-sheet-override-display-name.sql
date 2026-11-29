-- Result sheets: teacher can rename a platform (CDI) student on one sheet only.
-- NULL = use the account name. Safe to re-run.
ALTER TABLE sheet_overrides ADD COLUMN IF NOT EXISTS display_name TEXT;

-- Teacher can remove a platform (CDI) student from one sheet without deleting their attempts.
ALTER TABLE sheet_overrides ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;
