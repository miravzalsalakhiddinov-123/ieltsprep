-- Speaking practice topics (Part 1 / 2 / 3). Students practise with timers;
-- nothing is recorded. Also created automatically on first use
-- (lib/featureSchema.js).
CREATE TABLE IF NOT EXISTS speaking_topics (
  id SERIAL PRIMARY KEY,
  part SMALLINT NOT NULL CHECK (part IN (1, 2, 3)),
  title TEXT NOT NULL,
  -- Part 2: the "You should say" points shown on the cue card.
  cue_points JSONB NOT NULL DEFAULT '[]',
  -- Parts 1 and 3: the questions, in order. Part 2: optional follow-up question(s).
  questions JSONB NOT NULL DEFAULT '[]',
  published BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_speaking_topics_part ON speaking_topics(part, published);
ALTER TABLE speaking_topics ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN REVOKE ALL ON speaking_topics FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN REVOKE ALL ON speaking_topics FROM authenticated; END IF;
END $$;
