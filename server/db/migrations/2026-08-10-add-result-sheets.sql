-- Result sheets: a shareable results table for one test day.
-- Combines platform (CDI) attempts from a mock bundle with paper results the
-- teacher types in by hand. Safe to re-run.

CREATE TABLE IF NOT EXISTS result_sheets (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  exam_date DATE,                                   -- NULL = include CDI attempts from any day
  mock_id INTEGER REFERENCES mocks(id) ON DELETE SET NULL, -- CDI students come from this mock bundle
  reading_variant TEXT NOT NULL DEFAULT 'academic' CHECK (reading_variant IN ('academic','general')),
  public_token TEXT NOT NULL UNIQUE,                -- random, unguessable; the public link is /results/<token>
  is_public BOOLEAN NOT NULL DEFAULT true,          -- turn the public link on/off without deleting anything
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A sheet can include several CDI mock bundles.
CREATE TABLE IF NOT EXISTS result_sheet_mocks (
  sheet_id INTEGER NOT NULL REFERENCES result_sheets(id) ON DELETE CASCADE,
  mock_id INTEGER NOT NULL REFERENCES mocks(id) ON DELETE CASCADE,
  PRIMARY KEY (sheet_id, mock_id)
);
-- Carry over any single bundle chosen before multi-bundle support existed.
INSERT INTO result_sheet_mocks (sheet_id, mock_id)
  SELECT id, mock_id FROM result_sheets WHERE mock_id IS NOT NULL
  ON CONFLICT DO NOTHING;

-- exam_date is just a label by default. Only when this is true are CDI attempts
-- limited to the ones submitted on that day.
ALTER TABLE result_sheets ADD COLUMN IF NOT EXISTS filter_by_date BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS paper_results (
  id SERIAL PRIMARY KEY,
  sheet_id INTEGER NOT NULL REFERENCES result_sheets(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  listening_raw INTEGER,        -- correct answers out of 40
  reading_raw INTEGER,          -- correct answers out of 40
  writing_band REAL,
  speaking_band REAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_paper_results_sheet ON paper_results(sheet_id);
