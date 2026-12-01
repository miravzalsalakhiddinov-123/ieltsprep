// lib/courseSchema.js — creates the course tables (and imports the bundled
// course content) the first time the Courses API is used, so an existing
// database works without running the migration by hand.
// Same SQL as db/migrations/2026-12-02-courses.sql.
const { query } = require('../db/db');
const { ensureFeatureSchema } = require('./featureSchema');
const { importBundledCourses } = require('./courseImport');

const SQL = `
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

ALTER TABLE courses ADD COLUMN IF NOT EXISTS coming_soon BOOLEAN NOT NULL DEFAULT false; -- visible to students as "Coming soon", not openable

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
`;

let ready = null;
function ensureCourseSchema() {
  if (!ready) {
    ready = (async () => {
      await ensureFeatureSchema();      // study_sessions etc. must exist first
      await query(SQL);
      await importBundledCourses();
    })().catch(err => { ready = null; throw err; });
  }
  return ready;
}

function courseSchemaMiddleware(req, res, next) {
  ensureCourseSchema().then(() => next(), next);
}

module.exports = { ensureCourseSchema, courseSchemaMiddleware };
