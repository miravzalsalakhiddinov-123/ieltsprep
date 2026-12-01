// routes/writing.js — Writing Correction Studio.
// Staff (admin + assistants) mark up a student's essay with inline corrections
// and comments, score each criterion per task, optionally attach voice
// feedback, then publish. Students only ever see PUBLISHED reviews.
//
// Bands: each task's band is the average of its four criteria (TA/TR, CC, LR,
// GRA), rounded DOWN to the half band. The overall Writing band weights
// Task 2 twice as heavily as Task 1 (the standard IELTS weighting) and is
// also rounded down. A test with only one task uses that task's band.
const express = require('express');
const multer = require('multer');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { courseSchemaMiddleware } = require('../lib/courseSchema');
const { uploadTestFile, downloadTestFile, deleteTestFile } = require('../lib/supabaseStorage');
const { floorHalf, isBand } = require('../lib/bands');
const { sendMedia, audioType } = require('../lib/sendMedia');
const { blocksText } = require('../lib/courseContent');

const router = wrapRouter(express.Router());
router.use(courseSchemaMiddleware); // also creates the feature tables; course essays join course tables

// Voice notes are small (Opus/WebM is roughly 0.5 MB a minute). Vercel caps a
// request body at about 4.5 MB, so stay under that.
const uploadAudio = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });

const staff = [requireAuth, requireRole('admin', 'assistant')];
const CRITERIA = ['ta', 'cc', 'lr', 'gra'];
const TASK2_WEIGHT = 2;

function taskTexts(attempt) {
  const d = attempt.detail_json || {};
  return {
    task1: d.part1?.text ? d.part1.text : null,
    task2: d.part2?.text ? d.part2.text : null
  };
}

function taskAverage(criteria) {
  if (!criteria) return null;
  const vals = CRITERIA.map(k => criteria[k]);
  if (!vals.every(isBand)) return null;
  return vals.reduce((a, b) => a + Number(b), 0) / vals.length;
}

// Returns { task1_band, task2_band, overall_band } (nulls where incomplete).
function computeBands(tasks, texts) {
  const a1 = texts.task1 != null ? taskAverage(tasks.task1?.criteria) : null;
  const a2 = texts.task2 != null ? taskAverage(tasks.task2?.criteria) : null;
  let overall = null;
  const need1 = texts.task1 != null;
  const need2 = texts.task2 != null;
  if ((!need1 || a1 != null) && (!need2 || a2 != null) && (need1 || need2)) {
    if (need1 && need2) overall = (a1 + TASK2_WEIGHT * a2) / (1 + TASK2_WEIGHT);
    else overall = need1 ? a1 : a2;
  }
  return { task1_band: floorHalf(a1), task2_band: floorHalf(a2), overall_band: floorHalf(overall) };
}

// Keep only well-formed, in-range, non-overlapping annotations.
function cleanAnnotations(list, text) {
  if (!Array.isArray(list) || typeof text !== 'string') return [];
  const out = [];
  const sorted = list
    .filter(a => a && Number.isInteger(a.start) && Number.isInteger(a.end) && a.start >= 0 && a.end <= text.length && a.end >= a.start)
    .filter(a => a.kind === 'fix' || a.kind === 'comment')
    .sort((x, y) => x.start - y.start);
  let lastEnd = -1;
  for (const a of sorted) {
    if (a.start < lastEnd) continue;
    if (a.kind === 'comment' && a.end === a.start) continue;
    out.push({
      id: String(a.id || `${a.start}-${a.end}`).slice(0, 40),
      start: a.start,
      end: a.end,
      kind: a.kind,
      text: a.kind === 'fix' ? String(a.text ?? '').slice(0, 2000) : undefined,
      note: String(a.note ?? '').slice(0, 2000)
    });
    lastEnd = a.end;
  }
  return out;
}

function cleanTasks(input, texts) {
  const tasks = {};
  for (const key of ['task1', 'task2']) {
    if (texts[key] == null) continue;
    const t = input?.[key] || {};
    const criteria = {};
    for (const c of CRITERIA) criteria[c] = isBand(t.criteria?.[c]) ? Number(t.criteria[c]) : null;
    tasks[key] = { criteria, annotations: cleanAnnotations(t.annotations, texts[key]) };
  }
  return tasks;
}

// Course writing (test_type 'course_writing') takes its prompt from the course exercise.
async function loadAttempt(id) {
  const { rows } = await query(
    `SELECT a.*, u.name AS student_name, u.username AS student_username,
            COALESCE(t.title, ce.title) AS test_title, t.writing_task1_prompt, t.writing_task2_prompt,
            (t.writing_task1_image_key IS NOT NULL) AS has_task1_image,
            ce.id AS ce_id, ce.data AS ce_data, ce.lesson_id AS ce_lesson_id, co.id AS course_id, co.slug AS course_slug, co.title AS course_title
     FROM attempts a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN tests t ON t.id = a.test_id
     LEFT JOIN course_exercises ce ON ce.id = a.course_exercise_id
     LEFT JOIN courses co ON co.id = ce.course_id
     WHERE a.id = $1 AND a.test_type IN ('writing', 'course_writing')`,
    [id]
  );
  const a = rows[0] || null;
  if (a && a.test_type === 'course_writing' && a.ce_data) {
    const task = a.ce_data.task === 'task2' ? 'task2' : 'task1';
    const promptBlocks = a.ce_data.prompt || [];
    a[`writing_${task}_prompt`] = blocksText(promptBlocks) || blocksText(a.ce_data.intro) || null;
    a.prompt_images = promptBlocks.filter(b => b.type === 'image' && b.src).map(b => `/api/courses/${a.course_id}/assets/${encodeURIComponent(b.src)}`);
    a.course = { id: a.course_id, slug: a.course_slug, title: a.course_title, lesson_id: a.ce_lesson_id, exercise_id: a.ce_id };
  }
  return a;
}

async function versionsOf(a) {
  if (a.test_type !== 'course_writing' || !a.course_exercise_id) return [];
  const { rows } = await query(
    `SELECT x.id, x.finished_at, r.status AS review_status, r.overall_band FROM attempts x LEFT JOIN writing_reviews r ON r.attempt_id = x.id
     WHERE x.user_id = $1 AND x.course_exercise_id = $2 AND x.test_type = 'course_writing' ORDER BY x.finished_at`, [a.user_id, a.course_exercise_id]);
  return rows.map((r, i) => ({ id: r.id, version: i + 1, finished_at: r.finished_at, overall_band: r.review_status === 'published' ? r.overall_band : null }));
}

async function loadReview(attemptId) {
  const { rows } = await query('SELECT * FROM writing_reviews WHERE attempt_id = $1', [attemptId]);
  return rows[0] || null;
}

function shapeForStudent(attempt, review) {
  return {
    attempt_id: attempt.id,
    test_id: attempt.test_id,
    test_title: attempt.test_title,
    finished_at: attempt.finished_at,
    prompts: { task1: attempt.writing_task1_prompt, task2: attempt.writing_task2_prompt },
    has_task1_image: attempt.has_task1_image,
    prompt_images: attempt.prompt_images || [],
    course: attempt.course || null,
    texts: taskTexts(attempt),
    review: review && review.status === 'published' ? {
      tasks: review.tasks,
      general_comment: review.general_comment,
      task1_band: review.task1_band,
      task2_band: review.task2_band,
      overall_band: review.overall_band,
      has_audio: !!review.audio_key,
      published_at: review.published_at
    } : null
  };
}

// ---------------- Staff ----------------

// GET /api/writing/reviews?filter=todo|draft|published|all
router.get('/reviews', ...staff, async (req, res) => {
  const filter = req.query.filter || 'todo';
  const conds = ["a.test_type IN ('writing', 'course_writing')"];
  if (filter === 'todo') conds.push("(r.status IS NULL OR r.status = 'draft') AND a.status = 'pending_review'");
  if (filter === 'draft') conds.push("r.status = 'draft'");
  if (filter === 'published') conds.push("r.status = 'published'");
  const { rows } = await query(
    `SELECT a.id AS attempt_id, a.status AS attempt_status, a.band_estimate, a.band_final, a.finished_at, a.mock_id,
            u.name AS student_name, COALESCE(t.title, ce.title) AS test_title, co.title AS course_title, a.test_type,
            r.status AS review_status, r.overall_band, r.updated_at AS review_updated_at,
            (a.detail_json->'part1'->>'wordCount')::int AS task1_words,
            (a.detail_json->'part2'->>'wordCount')::int AS task2_words
     FROM attempts a
     JOIN users u ON u.id = a.user_id
     LEFT JOIN tests t ON t.id = a.test_id
     LEFT JOIN course_exercises ce ON ce.id = a.course_exercise_id
     LEFT JOIN courses co ON co.id = ce.course_id
     LEFT JOIN writing_reviews r ON r.attempt_id = a.id
     WHERE ${conds.join(' AND ')}
     ORDER BY a.finished_at ${filter === 'todo' ? 'ASC' : 'DESC'}
     LIMIT 300`
  );
  res.json(rows);
});

// GET /api/writing/reviews/:attemptId — everything the studio needs.
router.get('/reviews/:attemptId', ...staff, async (req, res) => {
  const attempt = await loadAttempt(req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Writing attempt not found' });
  const review = await loadReview(attempt.id);
  res.json({
    attempt_id: attempt.id,
    test_id: attempt.test_id,
    student_name: attempt.student_name,
    student_id: attempt.user_id,
    test_title: attempt.test_title,
    finished_at: attempt.finished_at,
    attempt_status: attempt.status,
    band_estimate: attempt.band_estimate,
    prompts: { task1: attempt.writing_task1_prompt, task2: attempt.writing_task2_prompt },
    has_task1_image: attempt.has_task1_image,
    prompt_images: attempt.prompt_images || [],
    course: attempt.course || null,
    versions: await versionsOf(attempt),
    texts: taskTexts(attempt),
    review: review ? { ...review, has_audio: !!review.audio_key, audio_key: undefined } : null
  });
});

// PUT /api/writing/reviews/:attemptId — save (draft, or update a published review)
// body: { tasks, general_comment }
router.put('/reviews/:attemptId', ...staff, async (req, res) => {
  const attempt = await loadAttempt(req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Writing attempt not found' });
  const texts = taskTexts(attempt);
  const tasks = cleanTasks(req.body?.tasks, texts);
  const bands = computeBands(tasks, texts);
  const comment = String(req.body?.general_comment ?? '').slice(0, 8000);
  const { rows } = await query(
    `INSERT INTO writing_reviews (attempt_id, reviewer_id, tasks, general_comment, task1_band, task2_band, overall_band, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now())
     ON CONFLICT (attempt_id) DO UPDATE SET reviewer_id = EXCLUDED.reviewer_id, tasks = EXCLUDED.tasks,
       general_comment = EXCLUDED.general_comment, task1_band = EXCLUDED.task1_band, task2_band = EXCLUDED.task2_band,
       overall_band = EXCLUDED.overall_band, updated_at = now()
     RETURNING *`,
    [attempt.id, req.user.userId, JSON.stringify(tasks), comment, bands.task1_band, bands.task2_band, bands.overall_band]
  );
  const review = rows[0];
  // Editing an already-published review keeps the student's band in sync.
  if (review.status === 'published' && review.overall_band != null) {
    await query("UPDATE attempts SET band_final = $1, status = 'reviewed' WHERE id = $2", [review.overall_band, attempt.id]);
  }
  res.json({ ...review, has_audio: !!review.audio_key, audio_key: undefined });
});

// POST /api/writing/reviews/:attemptId/publish — release to the student.
router.post('/reviews/:attemptId/publish', ...staff, async (req, res) => {
  const attempt = await loadAttempt(req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Writing attempt not found' });
  const review = await loadReview(attempt.id);
  if (!review) return res.status(400).json({ error: 'Save the review first.' });
  if (review.overall_band == null) return res.status(400).json({ error: 'Score all four criteria for every task before publishing.' });
  const firstTime = review.status !== 'published';
  await query("UPDATE writing_reviews SET status = 'published', published_at = COALESCE(published_at, now()), updated_at = now() WHERE attempt_id = $1", [attempt.id]);
  await query("UPDATE attempts SET band_final = $1, status = 'reviewed' WHERE id = $2", [review.overall_band, attempt.id]);
  if (attempt.course) {
    await query("UPDATE course_attempts SET status = 'reviewed', reviewed_by = $1, reviewed_at = now(), updated_at = now() WHERE writing_attempt_id = $2",
      [req.user.userId, attempt.id]);
  }
  if (firstTime) {
    const link = attempt.course
      ? `/courses/${attempt.course.slug}/lessons/${attempt.course.lesson_id}?exercise=${attempt.course.exercise_id}`
      : `/speaking-writing?tab=writing&attempt=${attempt.id}`;
    await query(
      'INSERT INTO messages (from_user_id, to_user_id, body, attempt_id, link) VALUES ($1, $2, $3, $4, $5)',
      [req.user.userId, attempt.user_id,
       `Your writing${attempt.test_title ? ` (${attempt.test_title})` : ''} has been corrected: Band ${Number(review.overall_band).toFixed(1)}. Open it to see the corrections and feedback.`,
       attempt.id, link]
    );
  }
  res.json({ ok: true });
});

// POST /api/writing/reviews/:attemptId/unpublish — hide again (e.g. published by mistake).
router.post('/reviews/:attemptId/unpublish', ...staff, async (req, res) => {
  await query("UPDATE writing_reviews SET status = 'draft', updated_at = now() WHERE attempt_id = $1", [req.params.attemptId]);
  await query("UPDATE course_attempts SET status = 'submitted', updated_at = now() WHERE writing_attempt_id = $1", [req.params.attemptId]);
  res.json({ ok: true });
});

// POST /api/writing/reviews/:attemptId/audio — multipart field "audio"
router.post('/reviews/:attemptId/audio', ...staff, uploadAudio.single('audio'), async (req, res) => {
  const attempt = await loadAttempt(req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Writing attempt not found' });
  if (!req.file) return res.status(400).json({ error: 'No audio received.' });
  if (!/^(audio\/|video\/(webm|mp4))/.test(req.file.mimetype)) return res.status(400).json({ error: 'That file is not an audio recording.' });
  const { key } = await uploadTestFile(req.file.buffer, `writing-feedback-${attempt.id}-${req.file.originalname || 'voice.webm'}`, req.file.mimetype);
  const existing = await loadReview(attempt.id);
  if (existing?.audio_key) { try { await deleteTestFile(existing.audio_key); } catch (_) { /* ignore */ } }
  await query(
    `INSERT INTO writing_reviews (attempt_id, reviewer_id, audio_key) VALUES ($1, $2, $3)
     ON CONFLICT (attempt_id) DO UPDATE SET audio_key = EXCLUDED.audio_key, updated_at = now()`,
    [attempt.id, req.user.userId, key]
  );
  res.json({ ok: true, has_audio: true });
});

// DELETE /api/writing/reviews/:attemptId/audio
router.delete('/reviews/:attemptId/audio', ...staff, async (req, res) => {
  const review = await loadReview(req.params.attemptId);
  if (review?.audio_key) {
    try { await deleteTestFile(review.audio_key); } catch (_) { /* ignore */ }
    await query('UPDATE writing_reviews SET audio_key = NULL, updated_at = now() WHERE attempt_id = $1', [review.attempt_id]);
  }
  res.json({ ok: true });
});

// GET /api/writing/reviews/:attemptId/audio — staff, or the student once published.
router.get('/reviews/:attemptId/audio', requireAuth, async (req, res) => {
  const { rows } = await query(
    'SELECT r.audio_key, r.status, a.user_id FROM writing_reviews r JOIN attempts a ON a.id = r.attempt_id WHERE r.attempt_id = $1',
    [req.params.attemptId]
  );
  const r = rows[0];
  const isStaff = ['admin', 'assistant'].includes(req.user.role);
  if (!r || !r.audio_key || (!isStaff && (r.user_id !== req.user.userId || r.status !== 'published'))) {
    return res.status(404).send('No voice feedback');
  }
  const { buffer, contentType } = await downloadTestFile(r.audio_key);
  sendMedia(req, res, buffer, audioType(r.audio_key, contentType));
});

// ---------------- Student ----------------

// GET /api/writing/mine — every writing submission, with its published review summary.
router.get('/mine', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT a.id AS attempt_id, a.finished_at, a.status AS attempt_status, a.mock_id, COALESCE(t.title, ce.title) AS test_title,
            co.title AS course_title, co.slug AS course_slug, ce.lesson_id AS course_lesson_id, ce.id AS course_exercise_id,
            (a.detail_json->'part1'->>'wordCount')::int AS task1_words,
            (a.detail_json->'part2'->>'wordCount')::int AS task2_words,
            CASE WHEN r.status = 'published' THEN r.overall_band END AS overall_band,
            CASE WHEN r.status = 'published' THEN r.task1_band END AS task1_band,
            CASE WHEN r.status = 'published' THEN r.task2_band END AS task2_band,
            CASE WHEN r.status = 'published' THEN r.tasks END AS tasks,
            (r.status = 'published') AS has_review,
            (r.status = 'published' AND r.audio_key IS NOT NULL) AS has_audio,
            CASE WHEN a.status <> 'pending_review' THEN a.band_final END AS band_final
     FROM attempts a
     LEFT JOIN tests t ON t.id = a.test_id
     LEFT JOIN course_exercises ce ON ce.id = a.course_exercise_id
     LEFT JOIN courses co ON co.id = ce.course_id
     LEFT JOIN writing_reviews r ON r.attempt_id = a.id
     WHERE a.user_id = $1 AND a.test_type IN ('writing', 'course_writing')
     ORDER BY a.finished_at DESC`,
    [req.user.userId]
  );
  // Only criteria go to the list, not the annotations.
  res.json(rows.map(({ tasks, ...r }) => ({
    ...r,
    criteria: tasks ? { task1: tasks.task1?.criteria || null, task2: tasks.task2?.criteria || null } : null
  })));
});

// GET /api/writing/mine/:attemptId — one corrected essay.
router.get('/mine/:attemptId', requireAuth, async (req, res) => {
  const attempt = await loadAttempt(req.params.attemptId);
  if (!attempt || attempt.user_id !== req.user.userId) return res.status(404).json({ error: 'Not found' });
  const review = await loadReview(attempt.id);
  res.json({ ...shapeForStudent(attempt, review), versions: await versionsOf(attempt) });
});

module.exports = router;
module.exports.computeBands = computeBands;
module.exports.cleanAnnotations = cleanAnnotations;
