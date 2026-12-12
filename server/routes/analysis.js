// routes/analysis.js — Analysis studio. A student's own notes on a practice
// test or a trainer task (synonym/paraphrase pairs, translations written above
// words, distractor notes, keyword table) are saved per user and can be
// downloaded as a small PDF.
const express = require('express');
const trial = require('../lib/trial');
const { query } = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const { buildAnalysisPdf } = require('../lib/analysisPdf');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

const SKILL = { reading: 'Reading', listening: 'Listening' };

// Resolves what is being analysed; null if it doesn't exist or isn't allowed.
// Free trial: analysing counts as opening that test / trainer task.
async function trialOk(req, res) {
  if (!trial.isGuest(req.user)) return true;
  const { kind, refId } = req.params;
  if (kind === 'trainer') return trial.gate(req, res, 'trainer', refId);
  const { rows } = await query('SELECT type, mock_id FROM tests WHERE id = $1', [refId]);
  if (!rows[0] || rows[0].mock_id) { res.status(403).json(trial.SIGNUP()); return false; }
  return trial.gate(req, res, rows[0].type, refId);
}

async function source(kind, refId, user) {
  const staff = ['admin', 'assistant'].includes(user.role);
  if (kind === 'test') {
    const { rows } = await query('SELECT id, title, type, mock_id, part_scope, part_number FROM tests WHERE id = $1', [refId]);
    const t = rows[0];
    if (!t || !['reading', 'listening'].includes(t.type)) return null;
    if (t.mock_id && !staff) return null; // full-mock sections stay closed
    const num = (t.title.match(/\btest\s*(\d+)/i) || [])[1];
    const part = t.part_scope === 'part' && t.part_number ? ` ${t.type === 'reading' ? 'Passage' : 'Part'} ${t.part_number}` : '';
    return {
      title: `${t.title} — ${SKILL[t.type]} analysis`,
      subtitle: `${SKILL[t.type]}${part}`,
      filename: num ? `Test ${num} - ${SKILL[t.type]}${part}` : `${t.title} - ${SKILL[t.type]}${part}`
    };
  }
  if (kind === 'trainer') {
    const { rows } = await query(
      `SELECT k.id, k.title, k.number, k.published, ty.qtype, ty.skill, ty.published AS type_published
       FROM trainer_tasks k JOIN trainer_types ty ON ty.id = k.type_id WHERE k.id = $1`, [refId]);
    const k = rows[0];
    if (!k || (!staff && (!k.published || !k.type_published))) return null;
    const base = k.number ? `Test ${k.number}` : k.title;
    return {
      title: `${base} — ${k.qtype}`,
      subtitle: `Listening & Reading Trainer · ${SKILL[k.skill]}${k.number && k.title && !/^test\s*\d+$/i.test(k.title) ? ` · ${k.title}` : ''}`,
      filename: `${base} - ${k.qtype}`
    };
  }
  return null;
}

function params(req, res) {
  const kind = req.params.kind;
  const refId = Number(req.params.refId);
  if (!['test', 'trainer'].includes(kind) || !Number.isInteger(refId) || refId <= 0) {
    res.status(400).json({ error: 'Unknown item' });
    return null;
  }
  return { kind, refId };
}

router.get('/:kind/:refId', requireAuth, async (req, res) => {
  if (!(await trialOk(req, res))) return;
  const p = params(req, res); if (!p) return;
  if (!(await source(p.kind, p.refId, req.user))) return res.status(404).json({ error: 'Not found' });
  const { rows } = await query('SELECT data, updated_at FROM analysis_notes WHERE user_id = $1 AND kind = $2 AND ref_id = $3', [req.user.userId, p.kind, p.refId]);
  res.json(rows[0] || { data: {}, updated_at: null });
});

router.put('/:kind/:refId', requireAuth, async (req, res) => {
  if (!(await trialOk(req, res))) return;
  const p = params(req, res); if (!p) return;
  if (!(await source(p.kind, p.refId, req.user))) return res.status(404).json({ error: 'Not found' });
  const data = req.body?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'data must be an object' });
  const json = JSON.stringify(data);
  if (json.length > 600000) return res.status(413).json({ error: 'Your analysis is too large to save — remove some notes.' });
  await query(
    `INSERT INTO analysis_notes (user_id, kind, ref_id, data, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (user_id, kind, ref_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [req.user.userId, p.kind, p.refId, json]
  );
  res.json({ ok: true });
});

router.get('/:kind/:refId/pdf', requireAuth, async (req, res) => {
  if (!(await trialOk(req, res))) return;
  const p = params(req, res); if (!p) return;
  const src = await source(p.kind, p.refId, req.user);
  if (!src) return res.status(404).json({ error: 'Not found' });
  const [{ rows: notes }, { rows: me }] = await Promise.all([
    query('SELECT data FROM analysis_notes WHERE user_id = $1 AND kind = $2 AND ref_id = $3', [req.user.userId, p.kind, p.refId]),
    query('SELECT name FROM users WHERE id = $1', [req.user.userId])
  ]);
  const pdf = await buildAnalysisPdf({ title: src.title, subtitle: src.subtitle, student: me[0]?.name, data: notes[0]?.data || {}, hideKey: p.kind === 'trainer' });
  const name = `${src.filename}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(pdf);
});

module.exports = router;
