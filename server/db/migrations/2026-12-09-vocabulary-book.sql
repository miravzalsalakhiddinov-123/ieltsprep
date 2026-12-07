
-- ---- Vocabulary book ("Vocabulary = Success"): word-by-word example sentences ----
CREATE TABLE IF NOT EXISTS vocab_book_enrollments (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (lang IN ('ru', 'uz')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS vocab_book_examples (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  test_n INTEGER NOT NULL,
  word_n INTEGER NOT NULL,
  example TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, test_n, word_n)
);
CREATE TABLE IF NOT EXISTS vocab_book_done (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  test_n INTEGER NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, test_n)
);
ALTER TABLE vocab_book_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE vocab_book_examples ENABLE ROW LEVEL SECURITY;
ALTER TABLE vocab_book_done ENABLE ROW LEVEL SECURITY;
