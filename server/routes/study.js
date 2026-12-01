// routes/study.js — Study timer (Pomodoro) sessions and reports.
// The browser runs the timer; when a focus block finishes (or the student
// stops early after at least a minute) it posts the session here.
// Reports are grouped by the student's local day (tz query param, an IANA
// zone like "Asia/Tashkent"), weeks start on Monday.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { courseSchemaMiddleware } = require('../lib/courseSchema');

const router = wrapRouter(express.Router());
router.use(courseSchemaMiddleware); // study_sessions.course_id comes from the course schema

const SKILLS = ['reading', 'listening', 'writing', 'speaking', 'vocabulary', 'other'];
const DEFAULT_TZ = process.env.APP_TIMEZONE || 'Asia/Tashkent';

function safeTz(tz) {
  try {
    if (tz && Intl.DateTimeFormat(undefined, { timeZone: tz })) return tz;
  } catch (_) { /* invalid zone */ }
  return DEFAULT_TZ;
}

// POST /api/study/sessions  { skill, seconds, started_at, ended_at }
router.post('/sessions', requireAuth, async (req, res) => {
  const { skill } = req.body || {};
  const seconds = Math.round(Number(req.body?.seconds));
  if (!SKILLS.includes(skill)) return res.status(400).json({ error: 'Unknown skill' });
  if (!Number.isFinite(seconds) || seconds < 60 || seconds > 14400) return res.status(400).json({ error: 'Sessions are logged from 1 minute up to 4 hours.' });
  const ended = req.body?.ended_at ? new Date(req.body.ended_at) : new Date();
  if (Number.isNaN(ended.getTime()) || ended.getTime() > Date.now() + 2 * 60 * 1000) return res.status(400).json({ error: 'Invalid end time' });
  const started = new Date(ended.getTime() - seconds * 1000);
  // Ignore an exact duplicate (e.g. the same block posted twice after a reload).
  const { rows: dup } = await query(
    'SELECT id FROM study_sessions WHERE user_id = $1 AND ended_at = $2 AND seconds = $3', [req.user.userId, ended, seconds]
  );
  if (dup[0]) return res.json({ id: dup[0].id, duplicate: true });
  const { rows } = await query(
    'INSERT INTO study_sessions (user_id, skill, seconds, started_at, ended_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [req.user.userId, skill, seconds, started, ended]
  );
  res.status(201).json({ id: rows[0].id });
});

// DELETE /api/study/sessions/:id — remove one of your own sessions (logged by mistake).
router.delete('/sessions/:id', requireAuth, async (req, res) => {
  await query('DELETE FROM study_sessions WHERE id = $1 AND user_id = $2', [req.params.id, req.user.userId]);
  res.json({ ok: true });
});

async function summaryFor(userId, tz) {
  // Days are the student's local calendar days.
  const day = `(started_at AT TIME ZONE $2)::date`;
  const today = `(now() AT TIME ZONE $2)::date`;
  const weekStart = `date_trunc('week', now() AT TIME ZONE $2)::date`;

  const [{ rows: totals }, { rows: week }, { rows: bySkill }, { rows: recent }, { rows: days }] = await Promise.all([
    query(
      `SELECT
         COALESCE(SUM(seconds) FILTER (WHERE ${day} = ${today}), 0)::int AS today,
         COALESCE(SUM(seconds) FILTER (WHERE ${day} >= ${weekStart}), 0)::int AS this_week,
         COALESCE(SUM(seconds) FILTER (WHERE ${day} >= ${weekStart} - 7 AND ${day} < ${weekStart}), 0)::int AS last_week,
         COALESCE(SUM(seconds), 0)::int AS all_time,
         COUNT(*)::int AS session_count,
         COUNT(*) FILTER (WHERE ${day} = ${today})::int AS today_sessions,
         COALESCE(SUM(seconds) FILTER (WHERE ${day} >= ${weekStart} AND course_id IS NOT NULL), 0)::int AS course_week
       FROM study_sessions WHERE user_id = $1`,
      [userId, tz]
    ),
    query(
      `SELECT to_char(${day}, 'YYYY-MM-DD') AS day, skill, SUM(seconds)::int AS seconds
       FROM study_sessions WHERE user_id = $1 AND ${day} >= ${weekStart} AND ${day} < ${weekStart} + 7
       GROUP BY 1, 2 ORDER BY 1`,
      [userId, tz]
    ),
    query(
      `SELECT skill, SUM(seconds)::int AS seconds,
              COALESCE(SUM(seconds) FILTER (WHERE ${day} >= ${weekStart}), 0)::int AS week_seconds
       FROM study_sessions WHERE user_id = $1 GROUP BY skill ORDER BY 2 DESC`,
      [userId, tz]
    ),
    query(
      `SELECT s.id, s.skill, s.seconds, s.started_at, s.ended_at, s.course_id, c.title AS course_title
       FROM study_sessions s LEFT JOIN courses c ON c.id = s.course_id WHERE s.user_id = $1 ORDER BY s.ended_at DESC LIMIT 12`,
      [userId]
    ),
    query(
      `SELECT DISTINCT to_char(${day}, 'YYYY-MM-DD') AS day FROM study_sessions WHERE user_id = $1 AND ${day} > ${today} - 400 ORDER BY 1 DESC`,
      [userId, tz]
    )
  ]);

  // Streak: consecutive local days with study, ending today (or yesterday).
  const dayStrs = days.map(r => r.day);
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: tz });
  let streak = 0;
  let cursor = new Date(todayStr + 'T00:00:00Z');
  if (!dayStrs.includes(todayStr)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  const set = new Set(dayStrs);
  while (set.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  return {
    tz,
    totals: { ...totals[0], streak_days: streak },
    week,
    by_skill: bySkill,
    recent
  };
}

// GET /api/study/summary?tz=Asia/Tashkent
router.get('/summary', requireAuth, async (req, res) => {
  res.json(await summaryFor(req.user.userId, safeTz(req.query.tz)));
});

// GET /api/study/admin/overview?tz= — every student's study time.
router.get('/admin/overview', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const tz = safeTz(req.query.tz);
  const day = `(s.started_at AT TIME ZONE $1)::date`;
  const weekStart = `date_trunc('week', now() AT TIME ZONE $1)::date`;
  const { rows } = await query(
    `SELECT u.id, u.name, u.username,
            COALESCE(SUM(s.seconds) FILTER (WHERE ${day} = (now() AT TIME ZONE $1)::date), 0)::int AS today,
            COALESCE(SUM(s.seconds) FILTER (WHERE ${day} >= ${weekStart}), 0)::int AS this_week,
            COALESCE(SUM(s.seconds) FILTER (WHERE ${day} >= ${weekStart} - 7 AND ${day} < ${weekStart}), 0)::int AS last_week,
            COALESCE(SUM(s.seconds), 0)::int AS all_time,
            MAX(s.ended_at) AS last_session_at
     FROM users u LEFT JOIN study_sessions s ON s.user_id = u.id
     WHERE u.role = 'student'
     GROUP BY u.id ORDER BY this_week DESC, all_time DESC, u.name`,
    [tz]
  );
  res.json(rows);
});

// GET /api/study/admin/student/:id?tz= — one student's full report.
router.get('/admin/student/:id', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query("SELECT id, name FROM users WHERE id = $1 AND role = 'student'", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.json({ student: rows[0], ...(await summaryFor(rows[0].id, safeTz(req.query.tz))) });
});

module.exports = router;
