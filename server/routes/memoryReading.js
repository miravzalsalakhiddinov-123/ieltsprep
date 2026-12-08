// routes/memoryReading.js — Memory reading: a reading-memory and comprehension
// exercise. The teacher adds texts; the student reads one, the text fades
// away word by word, then they write down what they remember and compare it
// with the original. There are no fixed answers and nothing is stored.
const express = require('express');
const trial = require('../lib/trial');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

const words = s => (String(s || '').match(/\S+/g) || []).length;
const cleanBody = s => String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function validate(b) {
  const title = String(b?.title ?? '').replace(/\s+/g, ' ').trim();
  const body = cleanBody(b?.body);
  const level = String(b?.level ?? '').trim().slice(0, 20) || null;
  if (!title) return { error: 'Give the text a title.' };
  if (title.length > 200) return { error: 'The title is too long.' };
  if (words(body) < 20) return { error: 'The text should be at least 20 words long.' };
  if (body.length > 20000) return { error: 'The text is too long (about 3,000 words at most).' };
  return { title, body, level, published: b?.published !== false };
}

// ---------- student ----------
router.get('/', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT id, title, level, body, created_at FROM memory_texts WHERE published ORDER BY created_at DESC, id DESC');
  res.json(rows.map(({ body, ...r }) => ({ ...r, word_count: words(body) })));
});

router.get('/:id(\\d+)', requireAuth, async (req, res) => {
  if (!(await trial.gate(req, res, 'memory', req.params.id))) return;
  const staff = ['admin', 'assistant'].includes(req.user.role);
  const { rows } = await query(`SELECT id, title, level, body, published FROM memory_texts WHERE id = $1 ${staff ? '' : 'AND published'}`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Text not found' });
  res.json({ ...rows[0], word_count: words(rows[0].body) });
});

// ---------- admin ----------
const admin = wrapRouter(express.Router());
admin.use(requireAuth, requireRole('admin'));

admin.get('/', async (req, res) => {
  const { rows } = await query('SELECT * FROM memory_texts ORDER BY created_at DESC, id DESC');
  res.json(rows.map(r => ({ ...r, word_count: words(r.body) })));
});
admin.post('/', async (req, res) => {
  const v = validate(req.body);
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    'INSERT INTO memory_texts (title, body, level, published, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [v.title, v.body, v.level, v.published, req.user.userId]
  );
  res.status(201).json({ ...rows[0], word_count: words(rows[0].body) });
});
admin.put('/:id', async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM memory_texts WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const v = validate({ ...cur[0], ...req.body });
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    'UPDATE memory_texts SET title = $2, body = $3, level = $4, published = $5, updated_at = now() WHERE id = $1 RETURNING *',
    [req.params.id, v.title, v.body, v.level, v.published]
  );
  res.json({ ...rows[0], word_count: words(rows[0].body) });
});
admin.delete('/:id', async (req, res) => {
  await query('DELETE FROM memory_texts WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

router.use('/admin', admin);
module.exports = router;
