// lib/featureSchema.js — makes sure the tables for dictation, the writing
// correction studio, speaking requests/feedback and the study timer exist.
// Runs once per server start, the first time one of those routes is hit, so
// an existing database works without anyone running the migration by hand.
// The same SQL lives in db/migrations/2026-12-01-dictation-feedback-speaking-study.sql.
const { query } = require('../db/db');

const SQL = `
-- Messages can deep-link to a page in the app (e.g. a corrected essay).
ALTER TABLE messages ADD COLUMN IF NOT EXISTS link TEXT;

-- ---- Listening dictation ----
-- transcript: the full text, with every missing word/phrase in [brackets].
-- Alternatives are separated with |, e.g. [colour|color].
CREATE TABLE IF NOT EXISTS dictations (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  audio_url TEXT NOT NULL,
  transcript TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dictation_attempts (
  id SERIAL PRIMARY KEY,
  dictation_id INTEGER NOT NULL REFERENCES dictations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers JSONB NOT NULL DEFAULT '[]',
  score_raw INTEGER NOT NULL,
  score_total INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dictation_attempts_user ON dictation_attempts(user_id, dictation_id);

-- ---- Writing correction studio ----
-- One review per writing attempt. tasks JSON:
--   { "task1": { "criteria": { "ta": 6, "cc": 6.5, "lr": 6, "gra": 5.5 },
--                "annotations": [ { "id", "start", "end", "kind": "fix"|"comment", "text", "note" } ] },
--     "task2": { ... } }
CREATE TABLE IF NOT EXISTS writing_reviews (
  attempt_id INTEGER PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE,
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  tasks JSONB NOT NULL DEFAULT '{}',
  general_comment TEXT,
  task1_band REAL,
  task2_band REAL,
  overall_band REAL,
  audio_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Speaking: session requests + feedback ----
CREATE TABLE IF NOT EXISTS speaking_requests (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preferred_at TIMESTAMPTZ NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','declined','completed','cancelled')),
  scheduled_at TIMESTAMPTZ,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_speaking_requests_user ON speaking_requests(user_id);

CREATE TABLE IF NOT EXISTS speaking_feedback (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id INTEGER REFERENCES speaking_requests(id) ON DELETE SET NULL,
  attempt_id INTEGER REFERENCES attempts(id) ON DELETE SET NULL,
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  fc REAL NOT NULL,
  lr REAL NOT NULL,
  gra REAL NOT NULL,
  pr REAL NOT NULL,
  overall REAL NOT NULL,
  comments TEXT,
  audio_key TEXT,
  session_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_speaking_feedback_user ON speaking_feedback(user_id);

-- ---- Study timer ----
CREATE TABLE IF NOT EXISTS study_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill TEXT NOT NULL CHECK (skill IN ('reading','listening','writing','speaking','vocabulary','other')),
  seconds INTEGER NOT NULL CHECK (seconds > 0 AND seconds <= 14400),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_study_sessions_user_time ON study_sessions(user_id, started_at);

-- Question types per test (Analytics → success rate by question type). Re-built when the classifier changes.
CREATE TABLE IF NOT EXISTS test_qtypes (
  test_id INTEGER PRIMARY KEY REFERENCES tests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  kinds JSONB NOT NULL DEFAULT '{}',
  classified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Memory reading (reading memory & comprehension practice) ----
CREATE TABLE IF NOT EXISTS memory_texts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  level TEXT,
  published BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE memory_texts ENABLE ROW LEVEL SECURITY;

-- ---- App settings (e.g. sidebar "coming soon" items) ----
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

-- ---- Analysis studio: a student's notes on a test or trainer task ----
CREATE TABLE IF NOT EXISTS analysis_notes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('test', 'trainer')),
  ref_id INTEGER NOT NULL,
  data JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, ref_id)
);
ALTER TABLE analysis_notes ENABLE ROW LEVEL SECURITY;

-- ---- Listening & Reading Trainer ----
CREATE TABLE IF NOT EXISTS trainer_types (
  id SERIAL PRIMARY KEY,
  skill TEXT NOT NULL CHECK (skill IN ('reading', 'listening')),
  qtype TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  video_url TEXT,
  published BOOLEAN NOT NULL DEFAULT false,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (skill, qtype)
);
CREATE TABLE IF NOT EXISTS trainer_tasks (
  id SERIAL PRIMARY KEY,
  type_id INTEGER NOT NULL REFERENCES trainer_types(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  number INTEGER,
  mode TEXT NOT NULL DEFAULT 'builder' CHECK (mode IN ('builder', 'html')),
  data JSONB NOT NULL DEFAULT '{}',
  file_path TEXT,
  audio_url TEXT,
  published BOOLEAN NOT NULL DEFAULT true,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trainer_tasks_type ON trainer_tasks(type_id, sort);
CREATE TABLE IF NOT EXISTS trainer_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id INTEGER NOT NULL REFERENCES trainer_tasks(id) ON DELETE CASCADE,
  best_correct INTEGER NOT NULL DEFAULT 0,
  last_correct INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  checks INTEGER NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task_id)
);
ALTER TABLE trainer_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE trainer_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE trainer_progress ENABLE ROW LEVEL SECURITY;

-- ---- Planner: daily tasks and challenges ----
CREATE TABLE IF NOT EXISTS planner_tasks (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  text TEXT NOT NULL,
  done BOOLEAN NOT NULL DEFAULT false,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_planner_tasks_user_day ON planner_tasks(user_id, day);
CREATE TABLE IF NOT EXISTS planner_challenges (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,   -- NULL for a teacher template
  template_id INTEGER REFERENCES planner_challenges(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 60),
  tasks JSONB NOT NULL DEFAULT '[]',
  start_date DATE,
  published BOOLEAN NOT NULL DEFAULT true,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_planner_challenges_user ON planner_challenges(user_id);
CREATE TABLE IF NOT EXISTS planner_checks (
  challenge_id INTEGER NOT NULL REFERENCES planner_challenges(id) ON DELETE CASCADE,
  day_index INTEGER NOT NULL,
  task_index INTEGER NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (challenge_id, day_index, task_index)
);
ALTER TABLE planner_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_checks ENABLE ROW LEVEL SECURITY;

-- ---- Speaking practice topics ----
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

-- ---- Mock test access (students request, teachers approve) ----
CREATE TABLE IF NOT EXISTS mock_access (
  mock_id INTEGER NOT NULL REFERENCES mocks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  note TEXT,
  reply TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (mock_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_mock_access_status ON mock_access(status);
ALTER TABLE mock_access ENABLE ROW LEVEL SECURITY;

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

-- ---- Free trial: guest accounts (role 'guest') + what each guest has tried ----
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_role_check' AND pg_get_constraintdef(oid) LIKE '%guest%') THEN
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'assistant', 'student', 'guest'));
  END IF;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS guest_ip TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS was_guest BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_guest ON users(role, created_at) WHERE role = 'guest';
CREATE TABLE IF NOT EXISTS trial_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, area, ref)
);
ALTER TABLE trial_usage ENABLE ROW LEVEL SECURITY;
-- Free preview lessons per course (NULL = the Free Trial default). Task 1 book opens 3.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'courses' AND column_name = 'free_lessons') THEN
    ALTER TABLE courses ADD COLUMN free_lessons INTEGER;
    UPDATE courses SET free_lessons = 3 WHERE slug = 'ielts-task1-ru' OR title ILIKE 'TASK 1%';
  END IF;
END $$;

-- Grammar bank: each student's best quiz score per unit.
CREATE TABLE IF NOT EXISTS grammar_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL,
  best INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  last INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, unit_id)
);
ALTER TABLE grammar_progress ENABLE ROW LEVEL SECURITY;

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

-- Brute-force protection: recent login / register / resend attempts (hashed IP or username key).
CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGSERIAL PRIMARY KEY,
  action TEXT NOT NULL,
  key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_key ON auth_attempts(action, key, created_at DESC);
ALTER TABLE auth_attempts ENABLE ROW LEVEL SECURITY;

-- Performance: indexes for the busiest attempt queries (history, review queue, mock results).
CREATE INDEX IF NOT EXISTS idx_attempts_user_type_time ON attempts(user_id, test_type, finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_attempts_pending ON attempts(finished_at) WHERE status = 'pending_review';
CREATE INDEX IF NOT EXISTS idx_attempts_mock ON attempts(mock_id) WHERE mock_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(from_user_id);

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

`;

let ready = null;
function ensureFeatureSchema() {
  if (!ready) {
    ready = query(SQL).catch(err => { ready = null; throw err; });
  }
  return ready;
}

// Express middleware form, for router.use(...)
function featureSchemaMiddleware(req, res, next) {
  ensureFeatureSchema().then(() => next(), next);
}

module.exports = { ensureFeatureSchema, featureSchemaMiddleware };
