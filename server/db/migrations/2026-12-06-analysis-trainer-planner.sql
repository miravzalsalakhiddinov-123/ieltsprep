-- Analysis studio, Listening & Reading Trainer, Planner (also created automatically on first use).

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
