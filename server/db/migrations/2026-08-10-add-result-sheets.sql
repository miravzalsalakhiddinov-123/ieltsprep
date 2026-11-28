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
