// routes/planner.js — personal daily to-do list + multi-day challenges
// (7/10/20/30 days or custom up to 60). Teachers publish challenge templates
// that students can start with one click.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
router.use(requireAuth);

const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s));
const cleanText = (s, n = 300) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---------- daily tasks ----------
router.get('/tasks', async (req, res) => {
  const day = req.query.day;
  if (!isDay(day)) return res.status(400).json({ error: 'day=YYYY-MM-DD required' });
  const { rows } = await query(
    'SELECT id, day::text AS day, text, done, sort FROM planner_tasks WHERE user_id = $1 AND day = $2 ORDER BY sort, id', [req.user.userId, day]);
  // unfinished tasks from the last 7 days, so nothing silently disappears
  const { rows: carry } = await query(
    `SELECT id, day::text AS day, text, done, sort FROM planner_tasks
     WHERE user_id = $1 AND day < $2 AND day >= ($2::date - 7) AND NOT done ORDER BY day, sort, id`, [req.user.userId, day]);
  res.json({ tasks: rows, overdue: carry });
});

router.post('/tasks', async (req, res) => {
  const text = cleanText(req.body?.text);
  const day = req.body?.day;
  if (!text) return res.status(400).json({ error: 'Write the task first.' });
  if (!isDay(day)) return res.status(400).json({ error: 'Invalid day' });
  const { rows: c } = await query('SELECT COUNT(*)::int AS n FROM planner_tasks WHERE user_id = $1 AND day = $2', [req.user.userId, day]);
  if (c[0].n >= 50) return res.status(400).json({ error: 'That day already has 50 tasks.' });
  const { rows } = await query(
    `INSERT INTO planner_tasks (user_id, day, text, sort) VALUES ($1, $2, $3,
      (SELECT COALESCE(MAX(sort), -1) + 1 FROM planner_tasks WHERE user_id = $1 AND day = $2))
     RETURNING id, day::text AS day, text, done, sort`, [req.user.userId, day, text]);
  res.status(201).json(rows[0]);
});

router.put('/tasks/:id(\\d+)', async (req, res) => {
  const { rows: ex } = await query('SELECT * FROM planner_tasks WHERE id = $1 AND user_id = $2', [req.params.id, req.user.userId]);
  const t = ex[0];
  if (!t) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const text = b.text === undefined ? t.text : cleanText(b.text);
  if (!text) return res.status(400).json({ error: 'The task can’t be empty.' });
  const day = b.day === undefined ? t.day : (isDay(b.day) ? b.day : null);
  if (!day) return res.status(400).json({ error: 'Invalid day' });
  const { rows } = await query(
    'UPDATE planner_tasks SET text = $2, done = $3, day = $4 WHERE id = $1 RETURNING id, day::text AS day, text, done, sort',
    [t.id, text, b.done === undefined ? t.done : !!b.done, day]);
  res.json(rows[0]);
});

router.delete('/tasks/:id(\\d+)', async (req, res) => {
  await query('DELETE FROM planner_tasks WHERE id = $1 AND user_id = $2', [req.params.id, req.user.userId]);
  res.json({ ok: true });
});

// ---------- challenges ----------
function parseChallenge(b) {
  const title = cleanText(b.title, 120);
  if (!title) return { error: 'Give the challenge a name.' };
  const days = parseInt(b.days, 10);
  if (!Number.isInteger(days) || days < 1 || days > 60) return { error: 'A challenge lasts 1–60 days.' };
  const tasks = (Array.isArray(b.tasks) ? b.tasks : []).map(t => cleanText(t, 200)).filter(Boolean).slice(0, 15);
  if (!tasks.length) return { error: 'Add at least one daily task.' };
  return { title, days, tasks, description: cleanText(b.description, 600) };
}

async function withProgress(rows, userId) {
  if (!rows.length) return rows;
  const { rows: checks } = await query(
    'SELECT challenge_id, day_index, task_index FROM planner_checks WHERE challenge_id = ANY($1)', [rows.map(r => r.id)]);
  return rows.map(r => {
    const mine = checks.filter(c => c.challenge_id === r.id);
    const total = r.days * r.tasks.length;
    const perDay = {};
    mine.forEach(c => { (perDay[c.day_index] ||= []).push(c.task_index); });
    return { ...r, checks: perDay, checked: mine.length, total, percent: total ? Math.round((mine.length / total) * 100) : 0 };
  });
}

router.get('/challenges', async (req, res) => {
  const { rows } = await query(
    `SELECT id, title, description, days, tasks, start_date::text AS start_date, archived, template_id, created_at
     FROM planner_challenges WHERE user_id = $1 ORDER BY archived, created_at DESC`, [req.user.userId]);
  const { rows: templates } = await query(
    `SELECT id, title, description, days, tasks FROM planner_challenges WHERE user_id IS NULL AND published ORDER BY days, id`);
  res.json({ challenges: await withProgress(rows, req.user.userId), templates });
});

router.post('/challenges', async (req, res) => {
  const b = req.body || {};
  let src = b;
  if (b.template_id) {
    const { rows } = await query('SELECT * FROM planner_challenges WHERE id = $1 AND user_id IS NULL AND published', [b.template_id]);
    if (!rows[0]) return res.status(404).json({ error: 'Template not found' });
    src = rows[0];
  }
  const v = parseChallenge(src);
  if (v.error) return res.status(400).json(v);
  const start = isDay(b.start_date) ? b.start_date : new Date().toISOString().slice(0, 10);
  const { rows: c } = await query('SELECT COUNT(*)::int AS n FROM planner_challenges WHERE user_id = $1 AND NOT archived', [req.user.userId]);
  if (c[0].n >= 10) return res.status(400).json({ error: 'You already have 10 active challenges — archive one first.' });
  const { rows } = await query(
    `INSERT INTO planner_challenges (user_id, template_id, title, description, days, tasks, start_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [req.user.userId, b.template_id || null, v.title, v.description, v.days, JSON.stringify(v.tasks), start]);
  res.status(201).json({ id: rows[0].id });
});

async function ownChallenge(id, userId) {
  const { rows } = await query('SELECT * FROM planner_challenges WHERE id = $1 AND user_id = $2', [id, userId]);
  return rows[0];
}

router.put('/challenges/:id(\\d+)', async (req, res) => {
  const c = await ownChallenge(req.params.id, req.user.userId);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const v = parseChallenge({ title: b.title ?? c.title, days: b.days ?? c.days, tasks: b.tasks ?? c.tasks, description: b.description ?? c.description });
  if (v.error) return res.status(400).json(v);
  const start = b.start_date === undefined ? c.start_date : (isDay(b.start_date) ? b.start_date : null);
  if (!start) return res.status(400).json({ error: 'Invalid start date' });
  await query(
    'UPDATE planner_challenges SET title = $2, description = $3, days = $4, tasks = $5, start_date = $6, archived = $7 WHERE id = $1',
    [c.id, v.title, v.description, v.days, JSON.stringify(v.tasks), start, b.archived === undefined ? c.archived : !!b.archived]);
  await query('DELETE FROM planner_checks WHERE challenge_id = $1 AND (day_index >= $2 OR task_index >= $3)', [c.id, v.days, v.tasks.length]);
  res.json({ ok: true });
});

router.delete('/challenges/:id(\\d+)', async (req, res) => {
  await query('DELETE FROM planner_challenges WHERE id = $1 AND user_id = $2', [req.params.id, req.user.userId]);
  res.json({ ok: true });
});

router.post('/challenges/:id(\\d+)/check', async (req, res) => {
  const c = await ownChallenge(req.params.id, req.user.userId);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const day = parseInt(req.body?.day_index, 10), task = parseInt(req.body?.task_index, 10);
  if (!(day >= 0 && day < c.days) || !(task >= 0 && task < c.tasks.length)) return res.status(400).json({ error: 'Out of range' });
  // can't tick days that haven't started yet
  const dayDate = new Date(c.start_date); dayDate.setDate(dayDate.getDate() + day);
  // one day of slack: the student's local date can be ahead of the server's (UTC)
  const limit = new Date(); limit.setDate(limit.getDate() + 1); limit.setHours(23, 59, 59, 999);
  if (dayDate > limit) return res.status(400).json({ error: 'That day hasn’t come yet.' });
  if (req.body?.checked === false) {
    await query('DELETE FROM planner_checks WHERE challenge_id = $1 AND day_index = $2 AND task_index = $3', [c.id, day, task]);
  } else {
    await query('INSERT INTO planner_checks (challenge_id, day_index, task_index) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [c.id, day, task]);
  }
  res.json({ ok: true });
});

// ---------- admin templates ----------
const admin = wrapRouter(express.Router());
admin.use(requireRole('admin'));
admin.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.title, t.description, t.days, t.tasks, t.published, t.created_at,
            (SELECT COUNT(*)::int FROM planner_challenges s WHERE s.template_id = t.id) AS started
     FROM planner_challenges t WHERE t.user_id IS NULL ORDER BY t.days, t.id`);
  res.json(rows);
});
admin.post('/', async (req, res) => {
  const v = parseChallenge(req.body || {});
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    `INSERT INTO planner_challenges (user_id, title, description, days, tasks, published) VALUES (NULL, $1, $2, $3, $4, $5) RETURNING id`,
    [v.title, v.description, v.days, JSON.stringify(v.tasks), req.body?.published !== false]);
  res.status(201).json({ id: rows[0].id });
});
admin.put('/:id(\\d+)', async (req, res) => {
  const { rows: ex } = await query('SELECT * FROM planner_challenges WHERE id = $1 AND user_id IS NULL', [req.params.id]);
  const t = ex[0];
  if (!t) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const v = parseChallenge({ title: b.title ?? t.title, days: b.days ?? t.days, tasks: b.tasks ?? t.tasks, description: b.description ?? t.description });
  if (v.error) return res.status(400).json(v);
  await query('UPDATE planner_challenges SET title = $2, description = $3, days = $4, tasks = $5, published = $6 WHERE id = $1',
    [t.id, v.title, v.description, v.days, JSON.stringify(v.tasks), b.published === undefined ? t.published : !!b.published]);
  res.json({ ok: true });
});
admin.delete('/:id(\\d+)', async (req, res) => {
  await query('UPDATE planner_challenges SET template_id = NULL WHERE template_id = $1', [req.params.id]);
  await query('DELETE FROM planner_challenges WHERE id = $1 AND user_id IS NULL', [req.params.id]);
  res.json({ ok: true });
});
router.use('/templates', admin);

module.exports = router;
