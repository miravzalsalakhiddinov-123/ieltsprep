-- Result sheets: (1) teacher can set/override Listening + Reading raw scores for
-- a platform (CDI) student on one sheet, or add a CDI student who never
-- submitted; (2) anonymous mode shows codes instead of names publicly.
-- Safe to re-run.

ALTER TABLE result_sheets ADD COLUMN IF NOT EXISTS anonymous BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS sheet_overrides (
  sheet_id INTEGER NOT NULL REFERENCES result_sheets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listening_raw INTEGER,        -- NULL = keep the student's own attempt
  reading_raw INTEGER,          -- NULL = keep the student's own attempt
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sheet_id, user_id)
);
