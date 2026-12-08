// routes/dictations.js — Listening Dictation.
// The teacher uploads a recording (a Google Drive link or a direct audio URL,
// exactly like a listening test) plus the full transcript with every missing
// word or phrase in [brackets]. Students listen and fill the gaps.
//
// The answers never reach the student's browser before they submit: the
// student only receives the transcript with gaps, and POST /:id/check marks
// their answers on the server and only then returns the correct words.
const express = require('express');
const trial = require('../lib/trial');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const { extractDriveFileId, fetchDriveFile } = require('../lib/driveAudio');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

// "The [river|stream] flows [north]." ->
//   segments: [{t:'The '}, {gap:0}, {t:' flows '}, {gap:1}, {t:'.'}]
//   answers:  [['river','stream'], ['north']]
function parseTranscript(transcript) {
  const segments = [];
  const answers = [];
  const re = /\[([^\]\n]+)\]/g;
  let last = 0;
  let m;
  while ((m = re.exec(transcript))) {
    if (m.index > last) segments.push({ t: transcript.slice(last, m.index) });
    const alts = m[1].split('|').map(s => s.trim()).filter(Boolean);
    if (alts.length) {
      segments.push({ gap: answers.length, len: alts[0].length });
      answers.push(alts);
    } else {
      segments.push({ t: m[0] });
    }
    last = m.index + m[0].length;
  }
  if (last < transcript.length) segments.push({ t: transcript.slice(last) });
  return { segments, answers };
}

// Forgiving comparison: case, surrounding punctuation, curly apostrophes and
// repeated spaces don't count against the student.
function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function mark(answers, given) {
  return answers.map((alts, i) => {
    const g = normalize(given[i]);
    return { correct: g.length > 0 && alts.some(a => normalize(a) === g), answer: given[i] || '', expected: alts[0] };
  });
}

// GET /api/dictations — list for students, with their best/last score.
router.get('/', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT d.id, d.title, d.transcript, d.created_at,
            best.score_raw AS best_score, last.score_raw AS last_score, last.score_total AS last_total,
            last.created_at AS last_attempt_at, COALESCE(cnt.n, 0)::int AS attempt_count
     FROM dictations d
     LEFT JOIN LATERAL (SELECT score_raw FROM dictation_attempts a WHERE a.dictation_id = d.id AND a.user_id = $1
                        ORDER BY score_raw DESC LIMIT 1) best ON true
     LEFT JOIN LATERAL (SELECT score_raw, score_total, created_at FROM dictation_attempts a WHERE a.dictation_id = d.id AND a.user_id = $1
                        ORDER BY created_at DESC LIMIT 1) last ON true
     LEFT JOIN LATERAL (SELECT COUNT(*) n FROM dictation_attempts a WHERE a.dictation_id = d.id AND a.user_id = $1) cnt ON true
     ORDER BY d.created_at DESC`,
    [req.user.userId]
  );
  res.json(rows.map(({ transcript, ...r }) => ({ ...r, gap_count: parseTranscript(transcript).answers.length })));
});

// GET /api/dictations/admin/all — staff list including the raw transcript.
router.get('/admin/all', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query(
    `SELECT d.*, (SELECT COUNT(*) FROM dictation_attempts a WHERE a.dictation_id = d.id)::int AS attempt_count
     FROM dictations d ORDER BY created_at DESC`
  );
  res.json(rows.map(r => ({ ...r, gap_count: parseTranscript(r.transcript).answers.length })));
});

function validate(body) {
  const title = String(body.title || '').trim();
  const audio_url = String(body.audio_url || '').trim();
  const transcript = String(body.transcript || '').replace(/\r\n/g, '\n').trim();
  if (!title) return { error: 'Give the dictation a title.' };
  if (!/^https?:\/\//i.test(audio_url)) return { error: 'Add the recording link (a Google Drive share link or a direct audio URL).' };
  if (!transcript) return { error: 'Paste the transcript.' };
  if (parseTranscript(transcript).answers.length === 0) return { error: 'Mark at least one missing word with [brackets].' };
  return { title, audio_url, transcript };
}

// POST /api/dictations — create
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const v = validate(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const { rows } = await query(
    'INSERT INTO dictations (title, audio_url, transcript) VALUES ($1, $2, $3) RETURNING *',
    [v.title, v.audio_url, v.transcript]
  );
  res.status(201).json(rows[0]);
});

// PUT /api/dictations/:id — edit
router.put('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const v = validate(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const { rows } = await query(
    'UPDATE dictations SET title = $1, audio_url = $2, transcript = $3 WHERE id = $4 RETURNING *',
    [v.title, v.audio_url, v.transcript, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// DELETE /api/dictations/:id
router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  await query('DELETE FROM dictations WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// GET /api/dictations/:id — what the student needs to take it: text with
// gaps (no answers), plus where to stream the audio from.
router.get('/:id', requireAuth, async (req, res) => {
  if (!(await trial.gate(req, res, 'dictation', req.params.id))) return;
  const { rows } = await query('SELECT * FROM dictations WHERE id = $1', [req.params.id]);
  const d = rows[0];
  if (!d) return res.status(404).json({ error: 'Not found' });
  const { segments, answers } = parseTranscript(d.transcript);
  const drive = !!extractDriveFileId(d.audio_url);
  res.json({
    id: d.id,
    title: d.title,
    segments,
    gap_count: answers.length,
    audio_src: drive ? `/api/dictations/${d.id}/audio` : d.audio_url
  });
});

// POST /api/dictations/:id/check  { answers: [..] } — mark + save the attempt.
router.post('/:id/check', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM dictations WHERE id = $1', [req.params.id]);
  const d = rows[0];
  if (!d) return res.status(404).json({ error: 'Not found' });
  const given = Array.isArray(req.body?.answers) ? req.body.answers.map(a => String(a ?? '').slice(0, 200)) : [];
  const { answers } = parseTranscript(d.transcript);
  const results = mark(answers, given);
  const score = results.filter(r => r.correct).length;
  await query(
    'INSERT INTO dictation_attempts (dictation_id, user_id, answers, score_raw, score_total) VALUES ($1, $2, $3, $4, $5)',
    [d.id, req.user.userId, JSON.stringify(given), score, answers.length]
  );
  res.json({ score_raw: score, score_total: answers.length, results });
});

// GET /api/dictations/:id/audio — Drive proxy, same as listening tests.
router.get('/:id/audio', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT audio_url FROM dictations WHERE id = $1', [req.params.id]);
  const d = rows[0];
  if (!d) return res.status(404).send('Not found');
  const fileId = extractDriveFileId(d.audio_url);
  if (!fileId) return res.redirect(d.audio_url);
  try {
    const driveRes = await fetchDriveFile(fileId, req.headers.range);
    res.status(driveRes.status === 206 ? 206 : 200);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = driveRes.headers.get(h);
      if (v) res.set(h, v);
    }
    if (!driveRes.headers.get('content-type')) res.set('content-type', 'audio/mpeg');
    if (!driveRes.headers.get('accept-ranges')) res.set('accept-ranges', 'bytes');
    const { Readable } = require('stream');
    Readable.fromWeb(driveRes.body).pipe(res);
  } catch (err) {
    res.status(502).send(err.message);
  }
});

module.exports = router;
module.exports.parseTranscript = parseTranscript;
module.exports.mark = mark;
