-- Grammar diagnostic test: one row per attempt (answers saved as they go).
CREATE TABLE IF NOT EXISTS grammar_diagnostic (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  score INTEGER,
  total INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_grammar_diag_user ON grammar_diagnostic(user_id, started_at DESC);
ALTER TABLE grammar_diagnostic ENABLE ROW LEVEL SECURITY;
