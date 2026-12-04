
-- ---- Speaking test simulation ----
-- One set = Part 1 (topics with questions), Part 2 (cue card), Part 3
-- (questions). Every question is a recording of the teacher's voice
-- (audio_key in the private storage bucket); question text is a private
-- note for the teacher and is never sent to students.
CREATE TABLE IF NOT EXISTS speaking_sim_sets (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  published BOOLEAN NOT NULL DEFAULT false,
  part1 JSONB NOT NULL DEFAULT '[]',
  part2 JSONB NOT NULL DEFAULT '{}',
  part3 JSONB NOT NULL DEFAULT '[]',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS speaking_sim_attempts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_id INTEGER REFERENCES speaking_sim_sets(id) ON DELETE SET NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_speaking_sim_attempts_user ON speaking_sim_attempts(user_id);
ALTER TABLE speaking_sim_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE speaking_sim_attempts ENABLE ROW LEVEL SECURITY;
