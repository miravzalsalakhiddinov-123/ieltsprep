-- schema.sql — run this once in the Supabase SQL Editor (Project -> SQL Editor -> New query)
-- before deploying. Safe to re-run on an existing database — every statement
-- is either idempotent (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT
-- EXISTS) or drops-then-recreates a constraint by name.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT, -- nullable: Google-signed-in users don't set one
  role TEXT NOT NULL CHECK (role IN ('admin','assistant','student')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Email verification: students now provide an email at signup and must
-- click a verification link before logging in. Nullable/false-default so
-- this is safe to run against an existing table — existing accounts
-- (including the seeded admin) are treated as already verified below.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_token TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_sent_at TIMESTAMPTZ;
UPDATE users SET is_verified = true WHERE role = 'admin';

-- Google sign-in support. Must come after the email column above, since the
-- unique index below is on that column.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS mocks (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tests (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('reading','listening','writing')),
  title TEXT NOT NULL,
  file_path TEXT,              -- Supabase Storage public URL for the uploaded HTML file (reading/listening)
  audio_url TEXT,               -- external URL for listening tests
  is_mock BOOLEAN NOT NULL DEFAULT false,
  mock_id INTEGER REFERENCES mocks(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_minutes INTEGER,               -- time limit shown as a countdown; auto-submits at 0. NULL = no limit.
  writing_tasks TEXT CHECK (writing_tasks IN ('task1','task2','both')), -- which writing task(s) this test has
  writing_task1_prompt TEXT,
  writing_task1_image_key TEXT,           -- Supabase Storage key for the Task 1 image (chart/diagram/letter prompt)
  writing_task2_prompt TEXT
);

-- Safe to re-run on an existing database that predates these columns:
ALTER TABLE tests ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS writing_tasks TEXT;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS writing_task1_prompt TEXT;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS writing_task1_image_key TEXT;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS writing_task2_prompt TEXT;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS reading_variant TEXT; -- 'academic' | 'general', reading tests only

-- Single-passage / single-part practice: a reading or listening test can now
-- be either the full thing ('full', the old/default behaviour) or just one
-- passage (reading, 1-3) / one part (listening, 1-4), so students can drill
-- section by section instead of always taking the whole test.
ALTER TABLE tests ADD COLUMN IF NOT EXISTS part_scope TEXT NOT NULL DEFAULT 'full' CHECK (part_scope IN ('full','part'));
ALTER TABLE tests ADD COLUMN IF NOT EXISTS part_number INTEGER;

CREATE TABLE IF NOT EXISTS attempts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  test_id INTEGER REFERENCES tests(id) ON DELETE SET NULL,
  test_type TEXT NOT NULL,
  mock_id INTEGER,
  score_raw REAL,
  score_total REAL,
  band_estimate REAL,
  band_final REAL,
  detail_json JSONB,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','pending_review','reviewed')),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  from_user_id INTEGER NOT NULL REFERENCES users(id),
  to_user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT,
  attempt_id INTEGER REFERENCES attempts(id),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS motivation (
  id SERIAL PRIMARY KEY,
  message TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fixes "can't delete a test that has attempts": the original schema had no
-- ON DELETE rule on attempts.test_id, which defaults to RESTRICT in Postgres,
-- so Postgres refused to delete any test a student had already taken. This
-- drops that old restrictive constraint (name may vary; both common
-- auto-generated forms are covered) and puts a SET NULL one in its place so
-- attempt history is kept but no longer blocks deletion.
DO $$
DECLARE
  c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'attempts'::regclass AND confrelid = 'tests'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE attempts DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE attempts ADD CONSTRAINT attempts_test_id_fkey FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE SET NULL;

-- Fixes "can't delete a student": attempts.user_id and messages.from_user_id /
-- to_user_id originally had no ON DELETE rule, which defaults to RESTRICT in
-- Postgres, so deleting any student who had ever taken a test or received a
-- message failed with a foreign-key violation. This makes deleting a student
-- also remove their attempt history and messages (CASCADE), and lets
-- messages that pointed at one of those deleted attempts just drop that link
-- (SET NULL) instead of blocking the delete.
DO $$
DECLARE
  c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'attempts'::regclass AND confrelid = 'users'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE attempts DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE attempts ADD CONSTRAINT attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

DO $$
DECLARE
  c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'messages'::regclass AND confrelid = 'users'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE messages DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE messages ADD CONSTRAINT messages_from_user_id_fkey FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE messages ADD CONSTRAINT messages_to_user_id_fkey FOREIGN KEY (to_user_id) REFERENCES users(id) ON DELETE CASCADE;

DO $$
DECLARE
  c text;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'messages'::regclass AND confrelid = 'attempts'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE messages DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE messages ADD CONSTRAINT messages_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES attempts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_attempts_test ON attempts(test_id);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_user_id);

-- Lessons: Speaking / Writing sample answers, added by the admin, read by
-- students on the Lessons page. Each sample is tagged with which task/part
-- it's a model answer for, so students can see that (plus the band level and
-- a small cover image) on the card BEFORE opening it.
CREATE TABLE IF NOT EXISTS lessons (
  id SERIAL PRIMARY KEY,
  skill TEXT NOT NULL CHECK (skill IN ('speaking','writing')),
  task_type TEXT NOT NULL CHECK (task_type IN ('task1','task2','part1','part2','part3')),
  title TEXT NOT NULL,
  band_level TEXT,             -- free text, e.g. "Band 7-8"
  image_key TEXT,               -- Supabase Storage key for the small cover image (optional)
  content TEXT NOT NULL,        -- the sample answer / model text itself
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lessons_skill ON lessons(skill);

-- Lessons v2: split into two kinds.
--   'sample'      — a model answer for a specific task, as before, now with
--                    its own question text (`prompt`) shown alongside it, and
--                    for Writing Task 2 an optional `plan`/outline. Task 1
--                    keeps using `image_key` for the chart/diagram photo.
--   'mini_lesson'  — a plain study article: just a title + content, no task,
--                    band, image, prompt, or plan.
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'sample' CHECK (kind IN ('sample','mini_lesson'));
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS prompt TEXT;   -- the question/task prompt (samples only)
ALTER TABLE lessons ADD COLUMN IF NOT EXISTS plan TEXT;     -- Task 2 outline/plan (writing samples only)
ALTER TABLE lessons ALTER COLUMN skill DROP NOT NULL;       -- mini-lessons don't need a skill
ALTER TABLE lessons ALTER COLUMN task_type DROP NOT NULL;   -- mini-lessons don't need a task
CREATE INDEX IF NOT EXISTS idx_lessons_kind ON lessons(kind);

-- Vocabulary trainer: replaces the old external-site link on the student
-- sidebar. Admin builds a tree of Category -> Set -> Words (+ two reading
-- texts per set). Students pick a category, then a set, then work through
-- flashcards -> the two texts -> a type-the-translation recall check.
CREATE TABLE IF NOT EXISTS vocab_categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE vocab_categories ADD COLUMN IF NOT EXISTS description TEXT;

CREATE TABLE IF NOT EXISTS vocab_sets (
  id SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES vocab_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  text1_title TEXT,
  text1_body TEXT,
  text2_title TEXT,
  text2_body TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vocab_sets_category ON vocab_sets(category_id);

CREATE TABLE IF NOT EXISTS vocab_words (
  id SERIAL PRIMARY KEY,
  set_id INTEGER NOT NULL REFERENCES vocab_sets(id) ON DELETE CASCADE,
  english TEXT NOT NULL,
  russian TEXT NOT NULL,
  uzbek TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vocab_words_set ON vocab_words(set_id);

-- Mini-blog: admin-only posts shown in the student sidebar (daily stories,
-- personal experiences, tips). Simple title/body, no categories.
CREATE TABLE IF NOT EXISTS blog_posts (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_blog_posts_created ON blog_posts(created_at DESC);

-- Result sheets (shareable per-day results table: CDI + paper). See migrations/2026-08-10-add-result-sheets.sql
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

-- Result sheets: anonymous public mode + teacher score overrides for CDI students.
ALTER TABLE result_sheets ADD COLUMN IF NOT EXISTS anonymous BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS sheet_overrides (
  sheet_id INTEGER NOT NULL REFERENCES result_sheets(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listening_raw INTEGER,
  reading_raw INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sheet_id, user_id)
);

-- ---- Added 2026-12-01: dictation, writing studio, speaking, study timer ----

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

-- ---- Added 2026-12-02: courses ----

CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT,
  author TEXT,
  description TEXT,
  language TEXT NOT NULL DEFAULT 'ru',
  published BOOLEAN NOT NULL DEFAULT false,
  sort INTEGER NOT NULL DEFAULT 0,
  content_source TEXT,               -- bundled content folder this course was imported from
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS course_modules (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  label TEXT,                        -- e.g. "ЧАСТЬ III"
  title TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_modules_course ON course_modules(course_id, sort);

CREATE TABLE IF NOT EXISTS course_lessons (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  module_id INTEGER NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  published BOOLEAN NOT NULL DEFAULT true,
  blocks JSONB NOT NULL DEFAULT '[]',  -- ordered content blocks (see client/src/components/course/Blocks.jsx)
  search_text TEXT NOT NULL DEFAULT '',
  minutes INTEGER,
  source_page INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_lessons_module ON course_lessons(module_id, sort);
CREATE INDEX IF NOT EXISTS idx_course_lessons_course ON course_lessons(course_id);

-- Exercises live in their own rows (answer keys never leave the server for
-- students); lesson blocks reference them by key: { "type": "exercise", "ref": key }.
CREATE TABLE IF NOT EXISTS course_exercises (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id INTEGER REFERENCES course_lessons(id) ON DELETE SET NULL,
  key TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('short','order','choice','writing')),
  title TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, key)
);

-- Images added by admins in the lesson editor (bundled book images are served from server/course-content).
CREATE TABLE IF NOT EXISTS course_assets (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  content_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, name)
);

-- Individual permissions. Access is active when revoked_at IS NULL and
-- (expires_at IS NULL OR expires_at > now()).
CREATE TABLE IF NOT EXISTS course_access (
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  note TEXT,
  PRIMARY KEY (course_id, user_id)
);

CREATE TABLE IF NOT EXISTS course_access_requests (
  id SERIAL PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  admin_note TEXT,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_requests_course ON course_access_requests(course_id, status);

CREATE TABLE IF NOT EXISTS course_lesson_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  first_viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  seconds INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, lesson_id)
);
CREATE INDEX IF NOT EXISTS idx_course_progress_course ON course_lesson_progress(course_id, user_id);

CREATE TABLE IF NOT EXISTS course_enrollment_state (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  last_lesson_id INTEGER REFERENCES course_lessons(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS course_bookmarks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS course_notes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

-- One row per draft or submission. A student has at most one 'draft' per
-- exercise; every submission is kept (version 1, 2, …) so earlier attempts and
-- corrections stay visible.
CREATE TABLE IF NOT EXISTS course_attempts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES course_exercises(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id INTEGER REFERENCES course_lessons(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','submitted','marked','reviewed')),
  version INTEGER NOT NULL DEFAULT 0,
  answers JSONB NOT NULL DEFAULT '{}',
  score INTEGER,
  max_score INTEGER,
  result JSONB,
  feedback TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  writing_attempt_id INTEGER REFERENCES attempts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_course_attempts_user ON course_attempts(user_id, exercise_id);
CREATE INDEX IF NOT EXISTS idx_course_attempts_course ON course_attempts(course_id, status);

-- Course writing goes through the normal attempts table (test_type 'course_writing')
-- so the Writing Correction Studio handles it like any other essay.
ALTER TABLE attempts ADD COLUMN IF NOT EXISTS course_exercise_id INTEGER REFERENCES course_exercises(id) ON DELETE SET NULL;
ALTER TABLE attempts ADD COLUMN IF NOT EXISTS parent_attempt_id INTEGER REFERENCES attempts(id) ON DELETE SET NULL;

-- Study time from course lessons counts in the study timer reports.
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS lesson_id INTEGER REFERENCES course_lessons(id) ON DELETE SET NULL;

-- Row Level Security: the app's server connects as the table owner and does
-- its own authorisation, so it is unaffected. Enabling RLS with no policies
-- means Supabase's public API roles (anon / authenticated) can read or write
-- nothing in these tables, even with the project's anon key.
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_enrollment_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_attempts ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON courses, course_modules, course_lessons, course_exercises, course_assets, course_access,
      course_access_requests, course_lesson_progress, course_enrollment_state, course_bookmarks, course_notes,
      course_attempts FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON courses, course_modules, course_lessons, course_exercises, course_assets, course_access,
      course_access_requests, course_lesson_progress, course_enrollment_state, course_bookmarks, course_notes,
      course_attempts FROM authenticated;
  END IF;
END $$;

-- ---- Speaking practice topics (2026-12-03) ----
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

-- ---- Courses: coming soon (2026-12-04) ----
ALTER TABLE courses ADD COLUMN IF NOT EXISTS coming_soon BOOLEAN NOT NULL DEFAULT false; -- visible to students as "Coming soon", not openable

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
