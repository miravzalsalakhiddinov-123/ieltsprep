-- Students' own flashcard decks (+ cards saved from course lessons) and vocab quiz results.
CREATE TABLE IF NOT EXISTS vocab_decks (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  color TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vocab_decks_user ON vocab_decks(user_id, updated_at DESC);
ALTER TABLE vocab_decks ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS vocab_cards (
  id SERIAL PRIMARY KEY,
  deck_id INTEGER NOT NULL REFERENCES vocab_decks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  en TEXT NOT NULL,
  tr TEXT NOT NULL,
  example TEXT,
  known BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vocab_cards_deck ON vocab_cards(deck_id, id);
CREATE INDEX IF NOT EXISTS idx_vocab_cards_user_en ON vocab_cards(user_id, lower(en));
ALTER TABLE vocab_cards ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS vocab_quiz_results (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vocab_quiz_user ON vocab_quiz_results(user_id, source, created_at DESC);
ALTER TABLE vocab_quiz_results ENABLE ROW LEVEL SECURITY;
