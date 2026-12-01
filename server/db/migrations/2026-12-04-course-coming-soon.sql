-- Courses can be shown to students as "Coming soon" before they open.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS coming_soon BOOLEAN NOT NULL DEFAULT false; -- visible to students as "Coming soon", not openable

-- Question types per test (Analytics → success rate by question type). Re-built when the classifier changes.
CREATE TABLE IF NOT EXISTS test_qtypes (
  test_id INTEGER PRIMARY KEY REFERENCES tests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  kinds JSONB NOT NULL DEFAULT '{}',
  classified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
