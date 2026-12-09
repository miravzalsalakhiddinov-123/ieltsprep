// routes/grammar.js — Grammar Bank: list of units, one unit, quiz results.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const G = require('../lib/grammar');
const trial = require('../lib/trial');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
router.use(requireAuth);

// The language a student already picked for the vocabulary book is a good default.
async function langHint(userId) {
  try {
    const { rows } = await query('SELECT lang FROM vocab_book_enrollments WHERE user_id = $1', [userId]);
    return rows[0]?.lang || null;
  } catch { return null; }
}

router.get('/', async (req, res) => {
  const d = G.data();
  const { rows } = await query('SELECT unit_id, best, total, last, attempts, updated_at FROM grammar_progress WHERE user_id = $1', [req.user.userId]);
  res.json({
    categories: d.categories,
    units: d.units.map(u => ({ id: u.id, cat: u.cat, en: u.en, title: u.title })),
    progress: Object.fromEntries(rows.map(r => [r.unit_id, r])),
    diagnostic: await diagSummary(req.user.userId),
    lang_hint: await langHint(req.user.userId)
  });
});

router.get('/:id(\\d+)', async (req, res) => {
  const u = G.unit(req.params.id);
  if (!u) return res.status(404).json({ error: 'Unit not found' });
  if (!(await trial.gate(req, res, 'grammar', u.id))) return;
  const all = G.data().units;
  const i = all.findIndex(x => x.id === u.id);
  // opening a unit marks it as read (attempts = times opened)
  const { rows } = await query(
    `INSERT INTO grammar_progress (user_id, unit_id) VALUES ($1, $2)
     ON CONFLICT (user_id, unit_id) DO UPDATE SET attempts = grammar_progress.attempts + 1, updated_at = now()
     RETURNING attempts, updated_at`, [req.user.userId, u.id]);
  const cat = G.data().categories.find(c => c.key === u.cat);
  const diag = await diagSummary(req.user.userId);
  const { quiz, ...rest } = u;
  res.json({
    ...rest, category: cat?.title || null,
    diagnostic: diag ? { finished_at: diag.finished_at, unit: diag.units?.[u.id] || null } : null,
    prev: i > 0 ? { id: all[i - 1].id, en: all[i - 1].en } : null,
    next: i < all.length - 1 ? { id: all[i + 1].id, en: all[i + 1].en } : null,
    progress: rows[0] || null,
    lang_hint: await langHint(req.user.userId)
  });
});

// ---------------- Diagnostic test ----------------
async function diagSummary(userId) {
  const { rows } = await query(
    `SELECT id, result, score, total, finished_at, started_at, answers FROM grammar_diagnostic
     WHERE user_id = $1 ORDER BY (finished_at IS NULL) DESC, COALESCE(finished_at, started_at) DESC LIMIT 2`, [userId]);
  const open = rows.find(r => !r.finished_at);
  const last = rows.find(r => r.finished_at);
  if (!open && !last) return null;
  return {
    open: open ? { id: open.id, answered: Object.keys(open.answers || {}).length, started_at: open.started_at } : null,
    id: last?.id || null, finished_at: last?.finished_at || null,
    score: last?.score ?? null, total: last?.total ?? null,
    pct: last?.result?.pct ?? null, level: last?.result?.level ?? null,
    cats: last?.result?.cats || null, units: last?.result?.units || null
  };
}

const publicQ = q => ({ qid: q.qid, unit: q.unit, cat: q.cat, q: q.q, options: q.options });

router.get('/diagnostic', async (req, res) => {
  const D = G.diagnostic();
  const { rows } = await query(
    `SELECT id, score, total, result->>'pct' AS pct, result->>'level' AS level, finished_at FROM grammar_diagnostic
     WHERE user_id = $1 AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 10`, [req.user.userId]);
  const { rows: open } = await query('SELECT id, answers, started_at FROM grammar_diagnostic WHERE user_id = $1 AND finished_at IS NULL ORDER BY started_at DESC LIMIT 1', [req.user.userId]);
  res.json({
    total: D.questions.length,
    sections: D.sections,
    questions: D.questions.map(publicQ),
    open: open[0] || null,
    history: rows.map(r => ({ ...r, pct: Number(r.pct) }))
  });
});

router.post('/diagnostic/start', async (req, res) => {
  const { rows: open } = await query('SELECT id, answers, started_at FROM grammar_diagnostic WHERE user_id = $1 AND finished_at IS NULL ORDER BY started_at DESC LIMIT 1', [req.user.userId]);
  if (open[0]) return res.json(open[0]);
  const { rows } = await query('INSERT INTO grammar_diagnostic (user_id) VALUES ($1) RETURNING id, answers, started_at', [req.user.userId]);
  res.json(rows[0]);
});

async function ownAttempt(req, res) {
  const { rows } = await query('SELECT * FROM grammar_diagnostic WHERE id = $1 AND user_id = $2', [req.params.did, req.user.userId]);
  if (!rows[0]) { res.status(404).json({ error: 'Test not found' }); return null; }
  return rows[0];
}

// Answers are saved as the student goes, so the test can be finished later.
router.put('/diagnostic/:did(\\d+)/answers', async (req, res) => {
  const a = await ownAttempt(req, res); if (!a) return;
  if (a.finished_at) return res.status(400).json({ error: 'This test is already finished.' });
  const D = G.diagnostic();
  const clean = {};
  for (const [qid, v] of Object.entries(req.body?.answers || {})) {
    const q = D.byQid.get(qid);
    if (q && (v === null || q.options.includes(v))) clean[qid] = v;
  }
  const merged = { ...(a.answers || {}), ...clean };
  for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
  await query('UPDATE grammar_diagnostic SET answers = $1, updated_at = now() WHERE id = $2', [JSON.stringify(merged), a.id]);
  res.json({ answered: Object.keys(merged).length });
});

router.post('/diagnostic/:did(\\d+)/finish', async (req, res) => {
  const a = await ownAttempt(req, res); if (!a) return;
  if (a.finished_at) return res.json({ id: a.id, ...a.result });
  const r = G.grade(a.answers || {});
  await query('UPDATE grammar_diagnostic SET result = $1, score = $2, total = $3, finished_at = now(), updated_at = now() WHERE id = $4',
    [JSON.stringify(r), r.score, r.total, a.id]);
  res.json({ id: a.id, ...r });
});

router.delete('/diagnostic/:did(\\d+)', async (req, res) => {
  const a = await ownAttempt(req, res); if (!a) return;
  if (a.finished_at) return res.status(400).json({ error: 'Finished tests are kept.' });
  await query('DELETE FROM grammar_diagnostic WHERE id = $1', [a.id]);
  res.json({ ok: true });
});

// Results with every question, the student's answer and the right one.
router.get('/diagnostic/:did(\\d+)', async (req, res) => {
  const a = await ownAttempt(req, res); if (!a) return;
  if (!a.finished_at) return res.status(400).json({ error: 'Finish the test to see the results.' });
  const D = G.diagnostic();
  const d = G.data();
  const { rows: prev } = await query(
    `SELECT score, total, finished_at FROM grammar_diagnostic WHERE user_id = $1 AND finished_at IS NOT NULL AND finished_at < $2
     ORDER BY finished_at DESC LIMIT 1`, [req.user.userId, a.finished_at]);
  res.json({
    id: a.id, finished_at: a.finished_at, started_at: a.started_at, ...a.result,
    previous: prev[0] || null,
    categories: d.categories,
    unit_list: d.units.map(u => ({ id: u.id, cat: u.cat, en: u.en, title: u.title })),
    review: D.questions.map(q => ({ ...publicQ(q), answer: q.answer, given: a.answers?.[q.qid] ?? null }))
  });
});

module.exports = router;
