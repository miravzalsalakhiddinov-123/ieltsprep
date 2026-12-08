// routes/mockAccess.js — students ask for a mock test to be opened; the
// teacher (owner or assistant) approves or declines. The student gets a
// message either way. Enforcement lives in routes/tests.js + attempts.js.
const express = require('express');
const trial = require('../lib/trial');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
router.use(requireAuth);

const staff = requireRole('admin', 'assistant');
const clean = (s, n) => String(s || '').trim().slice(0, n) || null;

async function notify(from, to, body, link) {
  try { await query('INSERT INTO messages (from_user_id, to_user_id, body, link) VALUES ($1, $2, $3, $4)', [from, to, body, link || null]); } catch { /* messages are a bonus */ }
}

// ---------- student ----------
// GET /api/mock-access/mine → { [mock_id]: { status, note, reply, requested_at, decided_at } }
router.get('/mine', async (req, res) => {
  const { rows } = await query(
    `SELECT mock_id, status, note, reply, requested_at, decided_at FROM mock_access WHERE user_id = $1`, [req.user.userId]);
  const { rows: started } = await query(
    `SELECT DISTINCT t.mock_id FROM attempts a JOIN tests t ON t.id = a.test_id WHERE a.user_id = $1 AND t.mock_id IS NOT NULL`, [req.user.userId]);
  const out = {};
  rows.forEach(r => { out[r.mock_id] = r; });
  started.forEach(r => { if (!out[r.mock_id] || out[r.mock_id].status !== 'approved') out[r.mock_id] = { ...(out[r.mock_id] || {}), status: 'approved', started: true }; });
  res.json(out);
});

router.post('/:mockId(\\d+)/request', trial.noGuest('Full mock tests are for registered students. Create a free account, then request this mock.'), async (req, res) => {
  const { rows: m } = await query('SELECT id, title FROM mocks WHERE id = $1', [req.params.mockId]);
  if (!m[0]) return res.status(404).json({ error: 'Mock not found' });
  const { rows: cur } = await query('SELECT status FROM mock_access WHERE mock_id = $1 AND user_id = $2', [m[0].id, req.user.userId]);
  if (cur[0]?.status === 'approved') return res.json({ status: 'approved' });
  const { rows } = await query(
    `INSERT INTO mock_access (mock_id, user_id, status, note, requested_at, reply, decided_at, decided_by)
     VALUES ($1, $2, 'pending', $3, now(), NULL, NULL, NULL)
     ON CONFLICT (mock_id, user_id) DO UPDATE SET status = 'pending', note = EXCLUDED.note, requested_at = now(), reply = NULL, decided_at = NULL, decided_by = NULL
     RETURNING status, note, requested_at`,
    [m[0].id, req.user.userId, clean(req.body?.note, 500)]);
  res.status(201).json(rows[0]);
});

router.delete('/:mockId(\\d+)/request', async (req, res) => {
  await query(`DELETE FROM mock_access WHERE mock_id = $1 AND user_id = $2 AND status = 'pending'`, [req.params.mockId, req.user.userId]);
  res.json({ ok: true });
});

// ---------- teacher ----------
router.get('/count', staff, async (req, res) => {
  const { rows } = await query(`SELECT COUNT(*)::int AS n FROM mock_access WHERE status = 'pending'`);
  res.json({ pending: rows[0].n });
});

router.get('/requests', staff, async (req, res) => {
  const status = ['pending', 'approved', 'denied'].includes(req.query.status) ? req.query.status : 'pending';
  const { rows } = await query(
    `SELECT a.mock_id, a.user_id, a.status, a.note, a.reply, a.requested_at, a.decided_at,
            u.name AS student_name, u.email AS student_email, m.title AS mock_title, d.name AS decided_by_name,
            (SELECT COUNT(*)::int FROM attempts x JOIN tests t ON t.id = x.test_id WHERE t.mock_id = a.mock_id AND x.user_id = a.user_id) AS sections_done,
            (SELECT COUNT(*)::int FROM tests t WHERE t.mock_id = a.mock_id) AS sections_total
     FROM mock_access a
     JOIN users u ON u.id = a.user_id
     JOIN mocks m ON m.id = a.mock_id
     LEFT JOIN users d ON d.id = a.decided_by
     WHERE a.status = $1
     ORDER BY ${status === 'pending' ? 'a.requested_at ASC' : 'a.decided_at DESC NULLS LAST'}
     LIMIT 300`, [status]);
  res.json(rows);
});

async function decide(req, res, status) {
  const mockId = parseInt(req.params.mockId, 10), userId = parseInt(req.params.userId, 10);
  const { rows: m } = await query('SELECT title FROM mocks WHERE id = $1', [mockId]);
  const { rows: u } = await query(`SELECT id FROM users WHERE id = $1 AND role = 'student'`, [userId]);
  if (!m[0] || !u[0]) return res.status(404).json({ error: 'Not found' });
  const reply = clean(req.body?.reply, 500);
  await query(
    `INSERT INTO mock_access (mock_id, user_id, status, reply, decided_at, decided_by)
     VALUES ($1, $2, $3, $4, now(), $5)
     ON CONFLICT (mock_id, user_id) DO UPDATE SET status = EXCLUDED.status, reply = EXCLUDED.reply, decided_at = now(), decided_by = EXCLUDED.decided_by`,
    [mockId, userId, status, reply, req.user.userId]);
  const body = status === 'approved'
    ? `Your mock test “${m[0].title}” is open — you can start it in Mock Center.${reply ? `\n\n${reply}` : ''}`
    : `Your request for the mock test “${m[0].title}” wasn’t approved this time.${reply ? `\n\n${reply}` : ''}`;
  await notify(req.user.userId, userId, body, '/mock');
  res.json({ ok: true, status });
}
router.post('/:mockId(\\d+)/:userId(\\d+)/approve', staff, (req, res) => decide(req, res, 'approved'));
router.post('/:mockId(\\d+)/:userId(\\d+)/deny', staff, (req, res) => decide(req, res, 'denied'));

// Close access again (the student can request once more).
router.delete('/:mockId(\\d+)/:userId(\\d+)', staff, async (req, res) => {
  await query('DELETE FROM mock_access WHERE mock_id = $1 AND user_id = $2', [req.params.mockId, req.params.userId]);
  res.json({ ok: true });
});

module.exports = router;
