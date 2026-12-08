// routes/trainer.js — Listening & Reading Trainer: one page per official
// question type (text explanation + optional YouTube video) with practice
// tasks. Tasks are built in the admin question studio (JSON) or uploaded as
// an HTML test file. Students do them in the analysis studio (no time limit,
// no auto-submit); their best score per task is kept.
const express = require('express');
const trial = require('../lib/trial');
const multer = require('multer');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const { uploadTestFile, downloadTestFile, deleteTestFile } = require('../lib/supabaseStorage');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

const TYPES = {
  reading: ['Note Completion', 'True / False / Not Given', 'Matching Paragraph Information', 'Matching Headings', 'Summary Completion',
    'Multiple Choice I (one answer)', 'Multiple Choice II (two answers)', 'Matching Features', 'Table Completion', 'Diagram Label Completion',
    'Yes / No / Not Given', 'Sentence Completion', 'Matching Sentence Endings', 'Flow-chart Completion', 'Short Answer Questions'],
  listening: ['Note Completion I (Part 1)', 'Form Completion', 'Table Completion', 'Multiple Choice I (one answer)', 'Multiple Choice II (two answers)',
    'Matching', 'Map / Diagram Labelling', 'Flow-chart Completion', 'Note Completion II (Part 4)']
};

let seeded = false;
async function seed() {
  if (seeded) return;
  for (const skill of Object.keys(TYPES)) {
    for (const [i, qtype] of TYPES[skill].entries()) {
      await query(
        `INSERT INTO trainer_types (skill, qtype, sort) VALUES ($1, $2, $3)
         ON CONFLICT (skill, qtype) DO UPDATE SET sort = EXCLUDED.sort`, [skill, qtype, i]);
    }
  }
  seeded = true;
}
router.use(async (req, res, next) => { try { await seed(); next(); } catch (e) { next(e); } });

const isStaff = u => ['admin', 'assistant'].includes(u.role);
const TASK_COLS = 'k.id, k.type_id, k.title, k.number, k.mode, k.audio_url, k.published, k.sort, k.created_at, (k.file_path IS NOT NULL) AS has_file';

// ---------- student ----------
router.get('/', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.skill, t.qtype, t.published, t.sort, (t.video_url IS NOT NULL AND t.video_url <> '') AS has_video,
            COUNT(k.id) FILTER (WHERE k.published)::int AS task_count,
            COUNT(p.task_id) FILTER (WHERE k.published AND p.completed_at IS NOT NULL)::int AS done_count
     FROM trainer_types t
     LEFT JOIN trainer_tasks k ON k.type_id = t.id
     LEFT JOIN trainer_progress p ON p.task_id = k.id AND p.user_id = $1
     GROUP BY t.id ORDER BY t.skill, t.sort`, [req.user.userId]);
  res.json({ reading: rows.filter(r => r.skill === 'reading'), listening: rows.filter(r => r.skill === 'listening') });
});

router.get('/types/:id', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM trainer_types WHERE id = $1', [req.params.id]);
  const t = rows[0];
  if (!t || (!t.published && !isStaff(req.user))) return res.status(404).json({ error: 'This question type isn’t open yet.' });
  const { rows: tasks } = await query(
    `SELECT ${TASK_COLS}, p.best_correct, p.last_correct, p.total, p.checks, p.completed_at
     FROM trainer_tasks k LEFT JOIN trainer_progress p ON p.task_id = k.id AND p.user_id = $2
     WHERE k.type_id = $1 ${isStaff(req.user) ? '' : 'AND k.published'}
     ORDER BY k.sort, k.number NULLS LAST, k.id`, [t.id, req.user.userId]);
  res.json({ ...t, tasks });
});

async function loadTask(id, user) {
  const { rows } = await query(
    `SELECT k.*, ty.skill, ty.qtype, ty.published AS type_published FROM trainer_tasks k JOIN trainer_types ty ON ty.id = k.type_id WHERE k.id = $1`, [id]);
  const k = rows[0];
  if (!k) return null;
  if (!isStaff(user) && (!k.published || !k.type_published)) return null;
  return k;
}

router.get('/tasks/:id', requireAuth, async (req, res) => {
  if (!(await trial.gate(req, res, 'trainer', req.params.id))) return;
  const k = await loadTask(req.params.id, req.user);
  if (!k) return res.status(404).json({ error: 'Task not found' });
  const { rows: sib } = await query(
    `SELECT id, title, number FROM trainer_tasks WHERE type_id = $1 ${isStaff(req.user) ? '' : 'AND published'} ORDER BY sort, number NULLS LAST, id`, [k.type_id]);
  const i = sib.findIndex(s => s.id === k.id);
  const { rows: prog } = await query('SELECT best_correct, last_correct, total, checks, completed_at FROM trainer_progress WHERE user_id = $1 AND task_id = $2', [req.user.userId, k.id]);
  const { file_path, ...rest } = k;
  res.json({ ...rest, has_file: !!file_path, prev: sib[i - 1] || null, next: sib[i + 1] || null, position: { index: i + 1, total: sib.length }, progress: prog[0] || null });
});

router.get('/tasks/:id/file', requireAuth, async (req, res) => {
  if (!(await trial.gate(req, res, 'trainer', req.params.id))) return;
  const k = await loadTask(req.params.id, req.user);
  if (!k || !k.file_path) return res.status(404).send('Not found');
  try {
    const { buffer } = await downloadTestFile(k.file_path);
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(buffer);
  } catch {
    res.status(404).send('File not found in storage');
  }
});

router.post('/tasks/:id/progress', requireAuth, async (req, res) => {
  const k = await loadTask(req.params.id, req.user);
  if (!k) return res.status(404).json({ error: 'Task not found' });
  const correct = Math.max(0, parseInt(req.body?.correct, 10) || 0);
  const total = Math.max(0, parseInt(req.body?.total, 10) || 0);
  if (!total || correct > total || total > 80) return res.status(400).json({ error: 'Invalid score' });
  const { rows } = await query(
    `INSERT INTO trainer_progress (user_id, task_id, best_correct, last_correct, total, checks, completed_at, updated_at)
     VALUES ($1, $2, $3, $3, $4, 1, now(), now())
     ON CONFLICT (user_id, task_id) DO UPDATE SET best_correct = GREATEST(trainer_progress.best_correct, EXCLUDED.best_correct),
       last_correct = EXCLUDED.last_correct, total = EXCLUDED.total, checks = trainer_progress.checks + 1,
       completed_at = COALESCE(trainer_progress.completed_at, now()), updated_at = now()
     RETURNING best_correct, last_correct, total, checks, completed_at`, [req.user.userId, k.id, correct, total]);
  res.json(rows[0]);
});

// ---------- admin ----------
const admin = wrapRouter(express.Router());
admin.use(requireAuth, requireRole('admin'));

admin.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT t.id, t.skill, t.qtype, t.published, t.sort, (t.video_url IS NOT NULL AND t.video_url <> '') AS has_video,
            length(t.explanation) > 0 AS has_text, COUNT(k.id)::int AS task_count
     FROM trainer_types t LEFT JOIN trainer_tasks k ON k.type_id = t.id GROUP BY t.id ORDER BY t.skill, t.sort`);
  res.json(rows);
});

admin.get('/types/:id', async (req, res) => {
  const { rows } = await query('SELECT * FROM trainer_types WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  const { rows: tasks } = await query(`SELECT ${TASK_COLS}, k.data FROM trainer_tasks k WHERE k.type_id = $1 ORDER BY k.sort, k.number NULLS LAST, k.id`, [req.params.id]);
  res.json({ ...rows[0], tasks });
});

function videoOk(url) {
  if (!url) return true;
  return /^https:\/\/(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com)\//i.test(url);
}

admin.put('/types/:id', async (req, res) => {
  const { rows } = await query('SELECT * FROM trainer_types WHERE id = $1', [req.params.id]);
  const t = rows[0];
  if (!t) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const video = b.video_url === undefined ? t.video_url : (String(b.video_url || '').trim() || null);
  if (!videoOk(video)) return res.status(400).json({ error: 'Paste a YouTube link (youtube.com or youtu.be).' });
  const explanation = b.explanation === undefined ? t.explanation : String(b.explanation || '').slice(0, 60000);
  const { rows: out } = await query(
    'UPDATE trainer_types SET explanation = $2, video_url = $3, published = $4, updated_at = now() WHERE id = $1 RETURNING *',
    [t.id, explanation, video, b.published === undefined ? t.published : !!b.published]);
  res.json(out[0]);
});

function parseTaskBody(b, existing) {
  const title = String(b.title ?? existing?.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'Give the task a title (e.g. “Test 3”).' };
  const numberRaw = b.number === undefined ? existing?.number : b.number;
  const number = numberRaw === '' || numberRaw == null ? null : parseInt(numberRaw, 10);
  if (number != null && (!Number.isInteger(number) || number < 0 || number > 9999)) return { error: 'The test number must be a whole number.' };
  const mode = b.mode || existing?.mode || 'builder';
  if (!['builder', 'html'].includes(mode)) return { error: 'Unknown mode' };
  let data = existing?.data || {};
  if (b.data !== undefined) {
    try { data = typeof b.data === 'string' ? JSON.parse(b.data) : b.data; } catch { return { error: 'Could not read the questions.' }; }
    if (!data || typeof data !== 'object') return { error: 'Could not read the questions.' };
    if (JSON.stringify(data).length > 400000) return { error: 'This task is too large.' };
  }
  const audio = b.audio_url === undefined ? existing?.audio_url : (String(b.audio_url || '').trim() || null);
  if (audio && !/^https?:\/\//i.test(audio)) return { error: 'The audio link must start with http:// or https://' };
  const published = b.published === undefined ? (existing ? existing.published : true) : (b.published === true || b.published === 'true');
  return { title, number, mode, data, audio_url: audio, published };
}

function builderProblem(data, skill) {
  const groups = Array.isArray(data?.groups) ? data.groups : [];
  if (!groups.length) return 'Add at least one group of questions.';
  if (skill === 'reading' && !String(data?.passage?.text || '').trim()) return 'Add the reading passage.';
  return null;
}

admin.post('/types/:id/tasks', upload.single('file'), async (req, res) => {
  const { rows: tr } = await query('SELECT * FROM trainer_types WHERE id = $1', [req.params.id]);
  if (!tr[0]) return res.status(404).json({ error: 'Not found' });
  const v = parseTaskBody(req.body || {});
  if (v.error) return res.status(400).json(v);
  if (v.mode === 'html' && !req.file) return res.status(400).json({ error: 'Choose the HTML file to upload.' });
  if (v.mode === 'builder') { const p = builderProblem(v.data, tr[0].skill); if (p) return res.status(400).json({ error: p }); }
  let file_path = null;
  if (req.file) file_path = (await uploadTestFile(req.file.buffer, req.file.originalname, 'text/html')).key;
  const { rows } = await query(
    `INSERT INTO trainer_tasks (type_id, title, number, mode, data, file_path, audio_url, published, sort)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT COALESCE(MAX(sort), -1) + 1 FROM trainer_tasks WHERE type_id = $1)) RETURNING id`,
    [tr[0].id, v.title, v.number, v.mode, JSON.stringify(v.data), file_path, v.audio_url, v.published]);
  res.status(201).json({ id: rows[0].id });
});

admin.put('/tasks/:id', upload.single('file'), async (req, res) => {
  const { rows } = await query('SELECT k.*, ty.skill FROM trainer_tasks k JOIN trainer_types ty ON ty.id = k.type_id WHERE k.id = $1', [req.params.id]);
  const k = rows[0];
  if (!k) return res.status(404).json({ error: 'Not found' });
  const v = parseTaskBody(req.body || {}, k);
  if (v.error) return res.status(400).json(v);
  if (v.mode === 'builder' && req.body?.data !== undefined) { const p = builderProblem(v.data, k.skill); if (p) return res.status(400).json({ error: p }); }
  let file_path = k.file_path;
  if (req.file) {
    file_path = (await uploadTestFile(req.file.buffer, req.file.originalname, 'text/html')).key;
    if (k.file_path) deleteTestFile(k.file_path).catch(() => {});
  }
  if (v.mode === 'html' && !file_path) return res.status(400).json({ error: 'Choose the HTML file to upload.' });
  await query(
    `UPDATE trainer_tasks SET title = $2, number = $3, mode = $4, data = $5, file_path = $6, audio_url = $7, published = $8, updated_at = now() WHERE id = $1`,
    [k.id, v.title, v.number, v.mode, JSON.stringify(v.data), file_path, v.audio_url, v.published]);
  res.json({ ok: true });
});

admin.delete('/tasks/:id', async (req, res) => {
  const { rows } = await query('DELETE FROM trainer_tasks WHERE id = $1 RETURNING file_path', [req.params.id]);
  if (rows[0]?.file_path) deleteTestFile(rows[0].file_path).catch(() => {});
  res.json({ ok: true });
});

router.use('/admin', admin);
module.exports = router;
