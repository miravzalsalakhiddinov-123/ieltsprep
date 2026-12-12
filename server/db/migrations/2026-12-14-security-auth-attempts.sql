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
