// routes/speakingPractice.js — IELTS Speaking practice topics.
// Admins add Part 1/2/3 topics; students get a random topic for the part they
// choose and practise with timers in the browser. Nothing is recorded.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const wrapRouter = require('../lib/wrapRouter');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const cleanList = a => (Array.isArray(a) ? a : []).map(clean).filter(Boolean).slice(0, 40);

function validate(body) {
  const part = Number(body?.part);
  if (![1, 2, 3].includes(part)) return { error: 'part must be 1, 2 or 3' };
  const title = clean(body.title);
  if (!title) return { error: 'A topic title is required.' };
  if (title.length > 300) return { error: 'The title is too long.' };
  const questions = cleanList(body.questions);
  const cue_points = part === 2 ? cleanList(body.cue_points) : [];
  if (part !== 2 && questions.length === 0) return { error: `“${title}”: add at least one question.` };
  return { part, title, questions, cue_points, published: body.published !== false };
}

const COLS = 'id, part, title, cue_points, questions, published, created_at, updated_at';

// ---------- student ----------

// GET /api/speaking-practice/parts — how many topics each part has.
router.get('/parts', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT part, COUNT(*)::int AS n FROM speaking_topics WHERE published GROUP BY part');
  const counts = { 1: 0, 2: 0, 3: 0 };
  rows.forEach(r => { counts[r.part] = r.n; });
  res.json(counts);
});

// GET /api/speaking-practice/random?part=1&exclude=3,7 — one random published topic.
// `exclude` lets the browser avoid repeating the topics the student just did.
router.get('/random', requireAuth, async (req, res) => {
  const part = Number(req.query.part);
  if (![1, 2, 3].includes(part)) return res.status(400).json({ error: 'part must be 1, 2 or 3' });
  const exclude = String(req.query.exclude || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
  let { rows } = await query(
    `SELECT ${COLS} FROM speaking_topics WHERE published AND part = $1 AND NOT (id = ANY($2::int[])) ORDER BY random() LIMIT 1`,
    [part, exclude]
  );
  // Every topic already seen — start the cycle again.
  if (!rows[0]) ({ rows } = await query(`SELECT ${COLS} FROM speaking_topics WHERE published AND part = $1 ORDER BY random() LIMIT 1`, [part]));
  if (!rows[0]) return res.status(404).json({ error: 'No topics for this part yet.' });
  res.json(rows[0]);
});

// ---------- admin ----------
const admin = wrapRouter(express.Router());
admin.use(requireAuth, requireRole('admin'));

admin.get('/', async (req, res) => {
  const { rows } = await query(`SELECT ${COLS} FROM speaking_topics ORDER BY part, created_at DESC, id DESC`);
  res.json(rows);
});

admin.post('/', async (req, res) => {
  const v = validate(req.body);
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    `INSERT INTO speaking_topics (part, title, cue_points, questions, published, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
    [v.part, v.title, JSON.stringify(v.cue_points), JSON.stringify(v.questions), v.published, req.user.userId]
  );
  res.status(201).json(rows[0]);
});

// POST /api/speaking-practice/admin/bulk { topics: [...] } — add many at once.
admin.post('/bulk', async (req, res) => {
  const list = Array.isArray(req.body?.topics) ? req.body.topics : [];
  if (!list.length) return res.status(400).json({ error: 'No topics to add.' });
  if (list.length > 300) return res.status(400).json({ error: 'Add up to 300 topics at a time.' });
  const valid = [];
  for (const t of list) {
    const v = validate(t);
    if (v.error) return res.status(400).json(v);
    valid.push(v);
  }
  for (const v of valid) {
    await query(
      `INSERT INTO speaking_topics (part, title, cue_points, questions, published, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
      [v.part, v.title, JSON.stringify(v.cue_points), JSON.stringify(v.questions), v.published, req.user.userId]
    );
  }
  res.status(201).json({ added: valid.length });
});

admin.put('/:id', async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM speaking_topics WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const v = validate({ ...cur[0], ...req.body });
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    `UPDATE speaking_topics SET part = $2, title = $3, cue_points = $4, questions = $5, published = $6, updated_at = now()
     WHERE id = $1 RETURNING ${COLS}`,
    [req.params.id, v.part, v.title, JSON.stringify(v.cue_points), JSON.stringify(v.questions), v.published]
  );
  res.json(rows[0]);
});

admin.delete('/:id', async (req, res) => {
  await query('DELETE FROM speaking_topics WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

router.use('/admin', admin);
module.exports = router;
