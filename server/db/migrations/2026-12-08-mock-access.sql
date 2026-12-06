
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
