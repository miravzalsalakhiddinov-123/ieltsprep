// routes/speakingSim.js — full Speaking test simulation (Parts 1–3) voiced by
// the teacher. Questions are audio clips only (students never see the text,
// except the Part 2 cue card). The student's performance is recorded and
// encoded in the browser and downloaded — nothing the student says is
// uploaded; only a small "finished" record is kept.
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
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });

// Shared across every set: the candidate instructions shown before the test,
// where to send the recording, and the teacher's standard examiner lines.
// keys made by uploadTestFile: "<time>-<random>-sim-<time>.<ext>"
const KEY_RE = /^[A-Za-z0-9_-]*sim-\d+\.[a-z0-9]+$/;
const CLIP_KEYS = ['welcome', 'part1_intro', 'part2_intro', 'part2_start', 'part2_end', 'part3_intro', 'end'];
const DEFAULT_SETTINGS = {
  send_to: 't.me/miravzalsalakhiddinov',
  instructions: [
    'IELTS Speaking — Instructions to candidates',
    '',
    'This is a recorded simulation of the IELTS Speaking test. It takes about 11–14 minutes and has three parts. The examiner’s questions are spoken only — they are not shown on the screen (except the Part 2 task card).',
    '',
    'Part 1 — Introduction and interview (4–5 minutes)',
    'The examiner asks you general questions about yourself and familiar topics, such as your home, work, studies and interests. You have 20 seconds to answer each question.',
    '',
    'Part 2 — Individual long turn (3–4 minutes)',
    'You will see a task card on the screen. You have one minute to prepare and you may make notes. Then speak about the topic for up to two minutes. Keep talking until the timer ends.',
    '',
    'Part 3 — Discussion (4–5 minutes)',
    'The examiner asks you more abstract questions connected to the Part 2 topic. Answer each question for at least 30 seconds and up to one minute. When you have finished an answer, click “Next question”.',
    '',
    'Before you start',
    '• Sit in a quiet room and use headphones if possible.',
    '• Allow microphone access and check that your voice is picked up.',
    '• Speak clearly and naturally. You cannot pause, repeat or go back.',
    '• Do not leave the page until the test is finished.',
    '',
    'At the end',
    'Your whole performance is recorded. Download the recording and send it to your teacher.'
  ].join('\n'),
  clips: {}
};

async function getSettings() {
  const { rows } = await query("SELECT value FROM app_settings WHERE key = 'speaking_sim'");
  const v = rows[0]?.value || {};
  return { ...DEFAULT_SETTINGS, ...v, clips: { ...(v.clips || {}) } };
}
async function saveSettings(v) {
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('speaking_sim', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(v)]);
}

// Every audio key that belongs to a set (to authorise /audio and clean up).
function setKeys(s) {
  const keys = [];
  (s.part1 || []).forEach(t => (t.questions || []).forEach(q => q.audio_key && keys.push(q.audio_key)));
  if (s.part2?.audio_key) keys.push(s.part2.audio_key);
  (s.part2?.followups || []).forEach(q => q.audio_key && keys.push(q.audio_key));
  (s.part3 || []).forEach(q => q.audio_key && keys.push(q.audio_key));
  return keys;
}

// What a student receives: audio keys + durations, never the question text.
function studentView(s) {
  return {
    id: s.id, title: s.title,
    part1: (s.part1 || []).map(t => ({ questions: (t.questions || []).filter(q => q.audio_key).map(q => ({ audio_key: q.audio_key })) })).filter(t => t.questions.length),
    part2: { cue: String(s.part2?.cue || ''), audio_key: s.part2?.audio_key || null },
    part3: (s.part3 || []).filter(q => q.audio_key).map(q => ({ audio_key: q.audio_key }))
  };
}
function counts(s) {
  const p1 = (s.part1 || []).reduce((a, t) => a + (t.questions || []).filter(q => q.audio_key).length, 0);
  const p3 = (s.part3 || []).filter(q => q.audio_key).length;
  return { p1, p1_topics: (s.part1 || []).filter(t => (t.questions || []).some(q => q.audio_key)).length, p2: !!String(s.part2?.cue || '').trim(), p3 };
}
const ready = c => c.p1 > 0 && c.p2 && c.p3 > 0;

// ---------- student ----------
router.get('/', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM speaking_sim_sets WHERE published ORDER BY sort, id');
  const { rows: done } = await query(
    'SELECT set_id, COUNT(*)::int AS times, MAX(finished_at) AS last FROM speaking_sim_attempts WHERE user_id = $1 GROUP BY set_id', [req.user.userId]);
  const settings = await getSettings();
  res.json({
    send_to: settings.send_to,
    sets: rows.filter(s => ready(counts(s))).map(s => {
      const d = done.find(x => x.set_id === s.id);
      return { id: s.id, title: s.title, ...counts(s), times: d?.times || 0, last: d?.last || null };
    })
  });
});

router.get('/sets/:id(\\d+)', requireAuth, async (req, res) => {
  if (!(await trial.gate(req, res, 'speaking_sim', req.params.id))) return;
  const { rows } = await query('SELECT * FROM speaking_sim_sets WHERE id = $1', [req.params.id]);
  const s = rows[0];
  const staff = ['admin', 'assistant'].includes(req.user.role);
  if (!s || (!s.published && !staff) || !ready(counts(s))) return res.status(404).json({ error: 'This speaking test isn’t available.' });
  const settings = await getSettings();
  res.json({ ...studentView(s), instructions: settings.instructions, send_to: settings.send_to, clips: settings.clips });
});

router.post('/sets/:id(\\d+)/finished', requireAuth, async (req, res) => {
  const secs = Math.max(0, Math.min(3600, parseInt(req.body?.seconds, 10) || 0));
  await query('INSERT INTO speaking_sim_attempts (user_id, set_id, seconds) VALUES ($1, $2, $3)', [req.user.userId, req.params.id, secs]);
  res.json({ ok: true });
});

// Audio clips: only keys that belong to a set or the shared examiner lines.
router.get('/audio/:key', requireAuth, async (req, res) => {
  const key = req.params.key;
  if (!KEY_RE.test(key)) return res.status(404).end();
  const settings = await getSettings();
  let allowed = Object.values(settings.clips).includes(key);
  if (!allowed) {
    const staff = ['admin', 'assistant'].includes(req.user.role);
    const { rows } = await query(`SELECT * FROM speaking_sim_sets ${staff ? '' : 'WHERE published'}`);
    allowed = rows.some(s => setKeys(s).includes(key));
  }
  if (!allowed) return res.status(404).end();
  try {
    const { buffer, contentType } = await downloadTestFile(key);
    res.set('Content-Type', contentType || 'audio/webm');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(buffer);
  } catch {
    res.status(404).end();
  }
});

// ---------- admin ----------
const admin = wrapRouter(express.Router());
admin.use(requireAuth, requireRole('admin'));

admin.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT s.*, (SELECT COUNT(*)::int FROM speaking_sim_attempts a WHERE a.set_id = s.id) AS finished
     FROM speaking_sim_sets s ORDER BY s.sort, s.id`);
  res.json({ sets: rows.map(s => ({ id: s.id, title: s.title, published: s.published, finished: s.finished, updated_at: s.updated_at, ...counts(s), ready: ready(counts(s)) })), settings: await getSettings() });
});

admin.get('/sets/:id(\\d+)', async (req, res) => {
  const { rows } = await query('SELECT * FROM speaking_sim_sets WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

const clean = (s, n) => String(s || '').slice(0, n);
const okKey = k => (typeof k === 'string' && KEY_RE.test(k)) ? k : null;
function parseSet(b) {
  const title = clean(b.title, 120).replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'Give the set a name (e.g. “Speaking Test 1”).' };
  const q = x => ({ note: clean(x?.note, 300), audio_key: okKey(x?.audio_key), seconds: Math.max(0, Math.min(120, Number(x?.seconds) || 0)) });
  const part1 = (Array.isArray(b.part1) ? b.part1 : []).slice(0, 6).map(t => ({ topic: clean(t?.topic, 120), questions: (Array.isArray(t?.questions) ? t.questions : []).slice(0, 12).map(q) }));
  const part2 = { cue: clean(b.part2?.cue, 1500), audio_key: okKey(b.part2?.audio_key), seconds: Math.max(0, Math.min(120, Number(b.part2?.seconds) || 0)) };
  const part3 = (Array.isArray(b.part3) ? b.part3 : []).slice(0, 8).map(q);
  return { title, part1, part2, part3, published: !!b.published };
}

admin.post('/sets', async (req, res) => {
  const v = parseSet(req.body || {});
  if (v.error) return res.status(400).json(v);
  const { rows } = await query(
    `INSERT INTO speaking_sim_sets (title, published, part1, part2, part3, sort)
     VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(sort), -1) + 1 FROM speaking_sim_sets)) RETURNING id`,
    [v.title, v.published, JSON.stringify(v.part1), JSON.stringify(v.part2), JSON.stringify(v.part3)]);
  res.status(201).json({ id: rows[0].id });
});

admin.put('/sets/:id(\\d+)', async (req, res) => {
  const { rows } = await query('SELECT * FROM speaking_sim_sets WHERE id = $1', [req.params.id]);
  const old = rows[0];
  if (!old) return res.status(404).json({ error: 'Not found' });
  const v = parseSet({ ...old, ...req.body });
  if (v.error) return res.status(400).json(v);
  if (v.published && !ready(counts(v))) return res.status(400).json({ error: 'Record at least one Part 1 question, write the Part 2 card and record at least one Part 3 question before publishing.' });
  await query('UPDATE speaking_sim_sets SET title = $2, published = $3, part1 = $4, part2 = $5, part3 = $6, updated_at = now() WHERE id = $1',
    [old.id, v.title, v.published, JSON.stringify(v.part1), JSON.stringify(v.part2), JSON.stringify(v.part3)]);
  // remove recordings that were replaced or deleted
  const now = new Set(setKeys(v));
  setKeys(old).filter(k => !now.has(k)).forEach(k => deleteTestFile(k).catch(() => {}));
  res.json({ ok: true });
});

admin.delete('/sets/:id(\\d+)', async (req, res) => {
  const { rows } = await query('DELETE FROM speaking_sim_sets WHERE id = $1 RETURNING *', [req.params.id]);
  if (rows[0]) setKeys(rows[0]).forEach(k => deleteTestFile(k).catch(() => {}));
  res.json({ ok: true });
});

// Upload one recorded/selected clip; returns its key. The set (or the
// settings) is saved separately with that key.
admin.post('/audio', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No audio received' });
  const type = (req.file.mimetype || '').split(';')[0];
  if (!/^audio\/|^video\/webm$/.test(type)) return res.status(400).json({ error: 'That isn’t an audio file.' });
  const ext = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac' }[type] || 'audio';
  const { key } = await uploadTestFile(req.file.buffer, `sim-${Date.now()}.${ext}`, type === 'video/webm' ? 'audio/webm' : type);
  res.status(201).json({ key });
});

admin.put('/settings', async (req, res) => {
  const cur = await getSettings();
  const b = req.body || {};
  const clips = { ...cur.clips };
  if (b.clips && typeof b.clips === 'object') {
    for (const k of CLIP_KEYS) {
      if (!(k in b.clips)) continue;
      const v = b.clips[k] ? okKey(b.clips[k]) : null;
      if (clips[k] && clips[k] !== v) deleteTestFile(clips[k]).catch(() => {});
      if (v) clips[k] = v; else delete clips[k];
    }
  }
  const send_to = b.send_to === undefined ? cur.send_to : clean(b.send_to, 200).trim();
  const instructions = b.instructions === undefined ? cur.instructions : clean(b.instructions, 8000);
  const next = { send_to, instructions, clips };
  await saveSettings(next);
  res.json(next);
});

router.use('/admin', admin);
module.exports = router;
