// routes/speaking.js — speaking session requests and speaking feedback.
//
// Requests: a student proposes a time; staff confirm it (optionally at a
// different time), decline it, or mark it done. Each change sends the
// student an inbox message.
//
// Feedback: staff score Fluency & Coherence, Lexical Resource, Grammatical
// Range & Accuracy and Pronunciation. The overall speaking band is their
// average rounded DOWN to the half band. Each feedback also writes a
// 'speaking' attempt, so the band shows on the dashboard, mocks and result
// sheets exactly like a score entered under Mock Bundles.
const express = require('express');
const trial = require('../lib/trial');
const multer = require('multer');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const { uploadTestFile, downloadTestFile, deleteTestFile } = require('../lib/supabaseStorage');
const { floorHalf, isBand } = require('../lib/bands');
const { sendMedia, audioType } = require('../lib/sendMedia');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

const uploadAudio = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });
const staff = [requireAuth, requireRole('admin', 'assistant')];
const TZ = process.env.APP_TIMEZONE || 'Asia/Tashkent';

function fmtTime(d) {
  try {
    return new Date(d).toLocaleString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return new Date(d).toISOString();
  }
}

function validDate(v) {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d : null;
}

async function notify(from, to, body, link) {
  await query('INSERT INTO messages (from_user_id, to_user_id, body, link) VALUES ($1, $2, $3, $4)', [from, to, body, link || null]);
}

// ---------------- Requests ----------------

// POST /api/speaking/requests  { preferred_at, note }
router.post('/requests', requireAuth, trial.noGuest('Create a free account to book a speaking session with your teacher.'), async (req, res) => {
  const when = validDate(req.body?.preferred_at);
  if (!when) return res.status(400).json({ error: 'Pick a date and time.' });
  if (when.getTime() < Date.now() - 5 * 60 * 1000) return res.status(400).json({ error: 'That time is in the past.' });
  const { rows: open } = await query(
    "SELECT COUNT(*)::int n FROM speaking_requests WHERE user_id = $1 AND status = 'pending'", [req.user.userId]
  );
  if (open[0].n >= 3) return res.status(400).json({ error: 'You already have 3 requests waiting for an answer.' });
  const { rows } = await query(
    'INSERT INTO speaking_requests (user_id, preferred_at, note) VALUES ($1, $2, $3) RETURNING *',
    [req.user.userId, when, String(req.body?.note || '').slice(0, 1000) || null]
  );
  res.status(201).json(rows[0]);
});

// GET /api/speaking/requests/mine
router.get('/requests/mine', requireAuth, async (req, res) => {
  const { rows } = await query(
    'SELECT * FROM speaking_requests WHERE user_id = $1 ORDER BY COALESCE(scheduled_at, preferred_at) DESC LIMIT 100',
    [req.user.userId]
  );
  res.json(rows);
});

// PUT /api/speaking/requests/:id/cancel — student withdraws a request.
router.put('/requests/:id/cancel', requireAuth, async (req, res) => {
  const { rows } = await query(
    `UPDATE speaking_requests SET status = 'cancelled', updated_at = now()
     WHERE id = $1 AND user_id = $2 AND status IN ('pending','confirmed') RETURNING *`,
    [req.params.id, req.user.userId]
  );
  if (!rows[0]) return res.status(400).json({ error: 'This request can no longer be cancelled.' });
  res.json(rows[0]);
});

// GET /api/speaking/requests?status=open|all
router.get('/requests', ...staff, async (req, res) => {
  const open = (req.query.status || 'open') === 'open';
  const { rows } = await query(
    `SELECT r.*, u.name AS student_name, u.username AS student_username,
            EXISTS (SELECT 1 FROM speaking_feedback f WHERE f.request_id = r.id) AS has_feedback
     FROM speaking_requests r JOIN users u ON u.id = r.user_id
     ${open ? "WHERE r.status IN ('pending','confirmed')" : ''}
     ORDER BY ${open ? "CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, COALESCE(r.scheduled_at, r.preferred_at) ASC" : 'r.created_at DESC'}
     LIMIT 300`
  );
  res.json(rows);
});

// PUT /api/speaking/requests/:id  { action: 'confirm'|'decline'|'complete', scheduled_at?, admin_note? }
router.put('/requests/:id', ...staff, async (req, res) => {
  const { action } = req.body || {};
  const { rows } = await query('SELECT * FROM speaking_requests WHERE id = $1', [req.params.id]);
  const r = rows[0];
  if (!r) return res.status(404).json({ error: 'Not found' });
  const note = String(req.body?.admin_note || '').slice(0, 1000) || null;

  if (action === 'confirm') {
    const when = req.body?.scheduled_at ? validDate(req.body.scheduled_at) : new Date(r.preferred_at);
    if (!when) return res.status(400).json({ error: 'Invalid time.' });
    const { rows: out } = await query(
      "UPDATE speaking_requests SET status = 'confirmed', scheduled_at = $1, admin_note = $2, updated_at = now() WHERE id = $3 RETURNING *",
      [when, note, r.id]
    );
    const moved = new Date(r.preferred_at).getTime() !== when.getTime();
    await notify(req.user.userId, r.user_id,
      `Your speaking session is confirmed for ${fmtTime(when)}${moved ? ' (a different time from the one you asked for)' : ''}.${note ? ` Note: ${note}` : ''}`,
      '/speaking-writing?tab=speaking');
    return res.json(out[0]);
  }
  if (action === 'decline') {
    const { rows: out } = await query(
      "UPDATE speaking_requests SET status = 'declined', admin_note = $1, updated_at = now() WHERE id = $2 RETURNING *",
      [note, r.id]
    );
    await notify(req.user.userId, r.user_id,
      `Your speaking request for ${fmtTime(r.preferred_at)} couldn't be booked.${note ? ` ${note}` : ' Please request another time.'}`,
      '/speaking-writing?tab=speaking');
    return res.json(out[0]);
  }
  if (action === 'complete') {
    const { rows: out } = await query(
      "UPDATE speaking_requests SET status = 'completed', updated_at = now() WHERE id = $1 RETURNING *", [r.id]
    );
    return res.json(out[0]);
  }
  res.status(400).json({ error: 'Unknown action' });
});

// ---------------- Feedback ----------------

function readScores(body) {
  const s = { fc: body.fc, lr: body.lr, gra: body.gra, pr: body.pr };
  if (!Object.values(s).every(isBand)) return null;
  for (const k of Object.keys(s)) s[k] = Number(s[k]);
  s.overall = floorHalf((s.fc + s.lr + s.gra + s.pr) / 4);
  return s;
}

// GET /api/speaking/feedback?student_id=
router.get('/feedback', ...staff, async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.student_id) { params.push(req.query.student_id); where = 'WHERE f.user_id = $1'; }
  const { rows } = await query(
    `SELECT f.*, (f.audio_key IS NOT NULL) AS has_audio, u.name AS student_name, rv.name AS reviewer_name
     FROM speaking_feedback f JOIN users u ON u.id = f.user_id LEFT JOIN users rv ON rv.id = f.reviewer_id
     ${where} ORDER BY f.created_at DESC LIMIT 300`,
    params
  );
  res.json(rows.map(({ audio_key, ...r }) => r));
});

// GET /api/speaking/feedback/mine
router.get('/feedback/mine', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT f.id, f.fc, f.lr, f.gra, f.pr, f.overall, f.comments, f.session_date, f.created_at,
            (f.audio_key IS NOT NULL) AS has_audio, rv.name AS reviewer_name
     FROM speaking_feedback f LEFT JOIN users rv ON rv.id = f.reviewer_id
     WHERE f.user_id = $1 ORDER BY COALESCE(f.session_date, f.created_at::date) DESC, f.created_at DESC`,
    [req.user.userId]
  );
  res.json(rows);
});

// POST /api/speaking/feedback — multipart: student_id, request_id?, fc, lr, gra, pr, comments, session_date?, audio?
router.post('/feedback', ...staff, uploadAudio.single('audio'), async (req, res) => {
  const b = req.body || {};
  const studentId = Number(b.student_id);
  if (!studentId) return res.status(400).json({ error: 'Choose a student.' });
  const { rows: st } = await query("SELECT id, name FROM users WHERE id = $1 AND role = 'student'", [studentId]);
  if (!st[0]) return res.status(400).json({ error: 'Student not found.' });
  const s = readScores(b);
  if (!s) return res.status(400).json({ error: 'Give all four criteria a band from 0 to 9 (half bands allowed).' });
  if (req.file && !/^(audio\/|video\/(webm|mp4))/.test(req.file.mimetype)) {
    return res.status(400).json({ error: 'That file is not an audio recording.' });
  }
  const requestId = b.request_id ? Number(b.request_id) : null;
  const sessionDate = b.session_date && /^\d{4}-\d{2}-\d{2}$/.test(b.session_date) ? b.session_date : null;

  let audioKey = null;
  if (req.file) {
    ({ key: audioKey } = await uploadTestFile(req.file.buffer, `speaking-feedback-${studentId}-${req.file.originalname || 'voice.webm'}`, req.file.mimetype));
  }
  const { rows: att } = await query(
    `INSERT INTO attempts (user_id, test_id, test_type, band_estimate, band_final, status)
     VALUES ($1, NULL, 'speaking', $2, $2, 'reviewed') RETURNING id`,
    [studentId, s.overall]
  );
  const { rows } = await query(
    `INSERT INTO speaking_feedback (user_id, request_id, attempt_id, reviewer_id, fc, lr, gra, pr, overall, comments, audio_key, session_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [studentId, requestId, att[0].id, req.user.userId, s.fc, s.lr, s.gra, s.pr, s.overall,
     String(b.comments || '').slice(0, 8000) || null, audioKey, sessionDate]
  );
  if (requestId) {
    await query("UPDATE speaking_requests SET status = 'completed', updated_at = now() WHERE id = $1 AND user_id = $2", [requestId, studentId]);
  }
  await notify(req.user.userId, studentId,
    `Your speaking feedback is ready: Band ${s.overall.toFixed(1)}.${audioKey ? ' Includes voice feedback.' : ''}`,
    '/speaking-writing?tab=speaking');
  const { audio_key, ...out } = rows[0];
  res.status(201).json({ ...out, has_audio: !!audio_key });
});

// PUT /api/speaking/feedback/:id — edit scores/comments; multipart, optional new audio, remove_audio=1
router.put('/feedback/:id', ...staff, uploadAudio.single('audio'), async (req, res) => {
  const { rows } = await query('SELECT * FROM speaking_feedback WHERE id = $1', [req.params.id]);
  const f = rows[0];
  if (!f) return res.status(404).json({ error: 'Not found' });
  const s = readScores(req.body || {});
  if (!s) return res.status(400).json({ error: 'Give all four criteria a band from 0 to 9 (half bands allowed).' });
  let audioKey = f.audio_key;
  if (req.file || req.body.remove_audio === '1') {
    if (audioKey) { try { await deleteTestFile(audioKey); } catch (_) { /* ignore */ } }
    audioKey = null;
  }
  if (req.file) {
    ({ key: audioKey } = await uploadTestFile(req.file.buffer, `speaking-feedback-${f.user_id}-${req.file.originalname || 'voice.webm'}`, req.file.mimetype));
  }
  const sessionDate = req.body.session_date && /^\d{4}-\d{2}-\d{2}$/.test(req.body.session_date) ? req.body.session_date : f.session_date;
  const { rows: out } = await query(
    `UPDATE speaking_feedback SET fc = $1, lr = $2, gra = $3, pr = $4, overall = $5, comments = $6, audio_key = $7, session_date = $8
     WHERE id = $9 RETURNING *`,
    [s.fc, s.lr, s.gra, s.pr, s.overall, String(req.body.comments || '').slice(0, 8000) || null, audioKey, sessionDate, f.id]
  );
  if (f.attempt_id) await query('UPDATE attempts SET band_estimate = $1, band_final = $1 WHERE id = $2', [s.overall, f.attempt_id]);
  const { audio_key, ...rest } = out[0];
  res.json({ ...rest, has_audio: !!audio_key });
});

// DELETE /api/speaking/feedback/:id — also removes its speaking band.
router.delete('/feedback/:id', ...staff, async (req, res) => {
  const { rows } = await query('DELETE FROM speaking_feedback WHERE id = $1 RETURNING *', [req.params.id]);
  const f = rows[0];
  if (f?.audio_key) { try { await deleteTestFile(f.audio_key); } catch (_) { /* ignore */ } }
  if (f?.attempt_id) {
    await query('UPDATE messages SET attempt_id = NULL WHERE attempt_id = $1', [f.attempt_id]);
    await query('DELETE FROM attempts WHERE id = $1', [f.attempt_id]);
  }
  res.json({ ok: true });
});

// GET /api/speaking/feedback/:id/audio — the student it belongs to, or staff.
router.get('/feedback/:id/audio', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT user_id, audio_key FROM speaking_feedback WHERE id = $1', [req.params.id]);
  const f = rows[0];
  const isStaff = ['admin', 'assistant'].includes(req.user.role);
  if (!f || !f.audio_key || (!isStaff && f.user_id !== req.user.userId)) return res.status(404).send('No voice feedback');
  const { buffer, contentType } = await downloadTestFile(f.audio_key);
  sendMedia(req, res, buffer, audioType(f.audio_key, contentType));
});

module.exports = router;
