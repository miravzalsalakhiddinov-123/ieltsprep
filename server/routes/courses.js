// routes/courses.js — interactive courses.
//
// Authorisation is enforced here on every request (the browser is never
// trusted): students only reach a course's lessons, exercises and images when
// the course is published AND they hold an active grant in course_access
// (not revoked, not expired). Admins and assistants can open everything,
// including unpublished content, for previewing. Answer keys never leave the
// server for students; marking happens here.
const express = require('express');
const trial = require('../lib/trial');
const multer = require('multer');
const fs = require('fs');
const { query, pool } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { courseSchemaMiddleware } = require('../lib/courseSchema');
const { publicExercise, markExercise, blocksText, exerciseText, estimateMinutes } = require('../lib/courseContent');
const { bundledAssetPath } = require('../lib/courseImport');
const { uploadTestFile, downloadTestFile } = require('../lib/supabaseStorage');

const router = wrapRouter(express.Router());
router.use(courseSchemaMiddleware);
// Admin routes are mounted first so "/admin/…" never matches a "/:courseId" route.
const admin = wrapRouter(express.Router());
router.use('/admin', admin);

const isStaff = u => u && (u.role === 'admin' || u.role === 'assistant');
const adminOnly = [requireAuth, requireRole('admin')];
const staffOnly = [requireAuth, requireRole('admin', 'assistant')];
const uploadImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });

const ACTIVE_SQL = 'revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())';

async function notify(from, to, body, link) {
  await query('INSERT INTO messages (from_user_id, to_user_id, body, link) VALUES ($1, $2, $3, $4)', [from, to, body, link || null]);
}

async function findCourse(idOrSlug) {
  const byId = /^\d+$/.test(String(idOrSlug));
  const { rows } = await query(`SELECT * FROM courses WHERE ${byId ? 'id = $1' : 'slug = $1'}`, [byId ? Number(idOrSlug) : String(idOrSlug)]);
  return rows[0] || null;
}

async function accessFor(user, course) {
  if (isStaff(user)) return { allowed: true, staff: true };
  if (!course.published) return course.coming_soon ? { allowed: false, comingSoon: true } : { allowed: false, hidden: true };
  const { rows } = await query('SELECT *, (' + ACTIVE_SQL + ') AS active FROM course_access WHERE course_id = $1 AND user_id = $2', [course.id, user.userId]);
  const grant = rows[0] || null;
  if (grant?.active) return { allowed: true, grant };
  // No access yet: the first lessons are a free preview (guests and students alike).
  const n = course.free_lessons != null ? course.free_lessons : ((await trial.settings()).limits.course_lessons || 0);
  const previewIds = new Set(n > 0 ? (await visibleLessons(course, user)).slice(0, n).map(l => l.id) : []);
  return { allowed: false, grant, previewIds };
}

// Is this request about a lesson / exercise inside the free preview?
async function inPreview(req, access) {
  if (!access.previewIds || !access.previewIds.size) return false;
  if (req.params.lessonId) return access.previewIds.has(Number(req.params.lessonId));
  if (req.params.exId) {
    const { rows } = await query('SELECT lesson_id FROM course_exercises WHERE id = $1', [req.params.exId]);
    return !!rows[0] && access.previewIds.has(rows[0].lesson_id);
  }
  return !!req.params.name;   // images used inside the preview lessons
}

// Loads req.course and checks permission. requireAccess=false still hides unpublished courses from students.
function withCourse(requireAccess = true) {
  return async (req, res, next) => {
    const course = await findCourse(req.params.courseId);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const access = await accessFor(req.user, course);
    if (access.hidden) return res.status(404).json({ error: 'Course not found' });
    if (requireAccess && !access.allowed) {
      if (await inPreview(req, access)) access.preview = true;
      else return res.status(403).json({
        error: access.previewIds?.size
          ? `This lesson is part of the full course. The first ${access.previewIds.size} lesson${access.previewIds.size > 1 ? 's are' : ' is'} free — ${trial.isGuest(req.user) ? 'create a free account and ' : ''}request access to unlock the rest.`
          : 'You don’t have access to this course yet.',
        code: access.previewIds?.size ? 'preview_locked' : 'no_access'
      });
    }
    req.course = course;
    req.access = access;
    next();
  };
}

// A lesson of req.course that the current user may open.
async function loadLesson(req, lessonId) {
  const { rows } = await query(
    `SELECT l.*, m.published AS module_published, m.title AS module_title, m.label AS module_label
     FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
     WHERE l.id = $1 AND l.course_id = $2`,
    [lessonId, req.course.id]
  );
  const l = rows[0];
  if (!l) return null;
  if (!isStaff(req.user) && (!l.published || !l.module_published)) return null;
  return l;
}

// Ordered list of the lessons the user can see (for outline, prev/next, progress).
async function visibleLessons(course, user) {
  const staff = isStaff(user);
  const { rows } = await query(
    `SELECT l.id, l.title, l.minutes, l.published, l.module_id, l.sort, m.sort AS module_sort, m.published AS module_published
     FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
     WHERE l.course_id = $1 ${staff ? '' : 'AND l.published AND m.published'}
     ORDER BY m.sort, m.id, l.sort, l.id`,
    [course.id]
  );
  return rows;
}

// ======================= Student =======================

// GET /api/courses — published courses with my access status.
router.get('/', requireAuth, async (req, res) => {
  const staff = isStaff(req.user);
  const { rows } = await query(
    `SELECT c.id, c.slug, c.title, c.subtitle, c.author, c.description, c.language, c.published, (c.coming_soon AND NOT c.published) AS coming_soon, c.free_lessons,
            (SELECT COUNT(*) FROM course_lessons l JOIN course_modules m ON m.id = l.module_id WHERE l.course_id = c.id AND l.published AND m.published)::int AS lesson_count,
            (SELECT COUNT(*) FROM course_modules m WHERE m.course_id = c.id AND m.published)::int AS module_count,
            (SELECT COUNT(*) FROM course_exercises e JOIN course_lessons l ON l.id = e.lesson_id WHERE e.course_id = c.id AND l.published)::int AS exercise_count,
            a.expires_at, a.revoked_at, (a.user_id IS NOT NULL AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now())) AS has_access,
            (SELECT status FROM course_access_requests r WHERE r.course_id = c.id AND r.user_id = $1 ORDER BY r.created_at DESC LIMIT 1) AS request_status,
            (SELECT COUNT(*) FROM course_lesson_progress p JOIN course_lessons l ON l.id = p.lesson_id JOIN course_modules m ON m.id = l.module_id
               WHERE p.user_id = $1 AND p.course_id = c.id AND p.completed_at IS NOT NULL AND l.published AND m.published)::int AS completed_count,
            s.last_lesson_id
     FROM courses c
     LEFT JOIN course_access a ON a.course_id = c.id AND a.user_id = $1
     LEFT JOIN course_enrollment_state s ON s.course_id = c.id AND s.user_id = $1
     ${staff ? '' : 'WHERE c.published OR c.coming_soon'}
     ORDER BY (c.coming_soon AND NOT c.published), c.sort, c.id`,
    [req.user.userId]
  );
  const freeN = (await trial.settings()).limits.course_lessons || 0;
  res.json(rows.map(r => {
    const has = staff ? true : (!!r.has_access && !r.coming_soon);
    return { ...r, has_access: has, preview_lessons: has || r.coming_soon ? 0 : Math.min(r.free_lessons != null ? r.free_lessons : freeN, r.lesson_count) };
  }));
});

// POST /api/courses/:courseId/request  { message }
router.post('/:courseId/request', requireAuth, trial.noGuest('Create a free account to request access to the full course — your preview progress is kept.'), withCourse(false), async (req, res) => {
  if (req.access.allowed) return res.status(400).json({ error: 'You already have access to this course.' });
  if (req.access.comingSoon) return res.status(400).json({ error: 'This course isn’t open yet — it’s coming soon.' });
  const { rows: pending } = await query(
    "SELECT id FROM course_access_requests WHERE course_id = $1 AND user_id = $2 AND status = 'pending'", [req.course.id, req.user.userId]
  );
  if (pending[0]) return res.status(400).json({ error: 'Your request is already waiting for approval.' });
  const { rows } = await query(
    'INSERT INTO course_access_requests (course_id, user_id, message) VALUES ($1, $2, $3) RETURNING *',
    [req.course.id, req.user.userId, String(req.body?.message || '').slice(0, 1000) || null]
  );
  res.status(201).json(rows[0]);
});

// GET /api/courses/:courseId — course page: outline + my progress (or a locked preview).
router.get('/:courseId', requireAuth, withCourse(false), async (req, res) => {
  const c = req.course;
  const base = { id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, author: c.author, description: c.description, language: c.language, published: c.published, coming_soon: !!c.coming_soon && !c.published };
  const { rows: modules } = await query(
    `SELECT id, label, title, sort, published FROM course_modules WHERE course_id = $1 ${isStaff(req.user) ? '' : 'AND published'} ORDER BY sort, id`, [c.id]
  );
  const lessons = await visibleLessons(c, req.user);
  if (!req.access.allowed) {
    const { rows: reqs } = await query(
      'SELECT status, created_at, admin_note FROM course_access_requests WHERE course_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 1',
      [c.id, req.user.userId]
    );
    // Locked: module titles and lesson counts only — no lesson content.
    if (req.access.comingSoon) {
      return res.json({ ...base, has_access: false, coming_soon: true, request: null, modules: modules.map(m => ({ id: m.id, label: m.label, title: m.title, lesson_count: lessons.filter(l => l.module_id === m.id).length })) });
    }
    const free = req.access.previewIds || new Set();
    const { rows: seen } = free.size ? await query(
      'SELECT lesson_id, completed_at FROM course_lesson_progress WHERE user_id = $1 AND lesson_id = ANY($2::int[])', [req.user.userId, [...free]]) : { rows: [] };
    return res.json({
      ...base, has_access: false,
      expired: !!req.access.grant && !req.access.grant.revoked_at && req.access.grant.expires_at && new Date(req.access.grant.expires_at) < new Date(),
      request: reqs[0] || null,
      guest: trial.isGuest(req.user),
      preview_count: free.size,
      total_lessons: lessons.length,
      modules: modules.map(m => ({
        id: m.id, label: m.label, title: m.title, lesson_count: lessons.filter(l => l.module_id === m.id).length,
        lessons: lessons.filter(l => l.module_id === m.id).map(l => ({
          id: l.id, title: l.title, minutes: l.minutes, free: free.has(l.id),
          visited: seen.some(x => x.lesson_id === l.id), completed: seen.some(x => x.lesson_id === l.id && x.completed_at)
        }))
      }))
    });
  }
  const uid = req.user.userId;
  const [{ rows: progress }, { rows: marks }, { rows: state }, { rows: exCounts }, { rows: attempted }] = await Promise.all([
    query('SELECT lesson_id, completed_at, seconds, last_viewed_at FROM course_lesson_progress WHERE user_id = $1 AND course_id = $2', [uid, c.id]),
    query('SELECT lesson_id FROM course_bookmarks WHERE user_id = $1 AND course_id = $2', [uid, c.id]),
    query('SELECT last_lesson_id FROM course_enrollment_state WHERE user_id = $1 AND course_id = $2', [uid, c.id]),
    query('SELECT lesson_id, COUNT(*)::int n FROM course_exercises WHERE course_id = $1 GROUP BY lesson_id', [c.id]),
    query("SELECT DISTINCT exercise_id, lesson_id FROM course_attempts WHERE user_id = $1 AND course_id = $2 AND status <> 'draft'", [uid, c.id])
  ]);
  const prog = Object.fromEntries(progress.map(p => [p.lesson_id, p]));
  const bm = new Set(marks.map(m => m.lesson_id));
  const exN = Object.fromEntries(exCounts.map(r => [r.lesson_id, r.n]));
  const doneEx = {};
  attempted.forEach(a => { doneEx[a.lesson_id] = (doneEx[a.lesson_id] || 0) + 1; });
  const outline = modules.map(m => ({
    id: m.id, label: m.label, title: m.title, published: m.published,
    lessons: lessons.filter(l => l.module_id === m.id).map(l => ({
      id: l.id, title: l.title, minutes: l.minutes, published: l.published,
      completed: !!prog[l.id]?.completed_at, visited: !!prog[l.id], bookmarked: bm.has(l.id),
      exercises: exN[l.id] || 0, exercises_done: doneEx[l.id] || 0
    }))
  }));
  const total = lessons.length;
  const completed = lessons.filter(l => prog[l.id]?.completed_at).length;
  res.json({
    ...base, has_access: true, preview: !!req.access.staff,
    expires_at: req.access.grant?.expires_at || null,
    modules: outline,
    progress: { total, completed, percent: total ? Math.round((completed / total) * 100) : 0, seconds: progress.reduce((a, p) => a + p.seconds, 0) },
    last_lesson_id: state[0]?.last_lesson_id && lessons.some(l => l.id === state[0].last_lesson_id) ? state[0].last_lesson_id : null
  });
});

// GET /api/courses/:courseId/stats — my course statistics.
router.get('/:courseId/stats', requireAuth, withCourse(), async (req, res) => {
  const c = req.course; const uid = req.user.userId;
  const lessons = await visibleLessons(c, req.user);
  const ids = lessons.map(l => l.id);
  const [{ rows: prog }, { rows: latest }, { rows: exTotal }, { rows: weekly }] = await Promise.all([
    query('SELECT lesson_id, completed_at, seconds FROM course_lesson_progress WHERE user_id = $1 AND course_id = $2', [uid, c.id]),
    query(
      `SELECT DISTINCT ON (a.exercise_id) a.exercise_id, a.status, a.score, a.max_score, e.type
       FROM course_attempts a JOIN course_exercises e ON e.id = a.exercise_id
       WHERE a.user_id = $1 AND a.course_id = $2 AND a.status <> 'draft'
       ORDER BY a.exercise_id, a.version DESC`, [uid, c.id]),
    query('SELECT COUNT(*)::int n FROM course_exercises WHERE course_id = $1 AND lesson_id = ANY($2::int[])', [c.id, ids]),
    query(
      `SELECT to_char((started_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day, SUM(seconds)::int AS seconds
       FROM study_sessions WHERE user_id = $1 AND course_id = $2 AND started_at > now() - interval '7 days' GROUP BY 1 ORDER BY 1`, [uid, c.id])
  ]);
  const marked = latest.filter(a => a.max_score);
  const score = marked.reduce((s, a) => s + (a.score || 0), 0);
  const max = marked.reduce((s, a) => s + a.max_score, 0);
  const { rows: writing } = await query(
    `SELECT COUNT(*)::int AS submitted, COUNT(r.attempt_id) FILTER (WHERE r.status = 'published')::int AS corrected,
            (ARRAY_AGG(r.overall_band ORDER BY r.published_at DESC) FILTER (WHERE r.status = 'published'))[1] AS latest_band
     FROM attempts a LEFT JOIN writing_reviews r ON r.attempt_id = a.id
     WHERE a.user_id = $1 AND a.test_type = 'course_writing' AND a.course_exercise_id IN (SELECT id FROM course_exercises WHERE course_id = $2)`,
    [uid, c.id]
  );
  res.json({
    lessons: { total: lessons.length, completed: prog.filter(p => p.completed_at && ids.includes(p.lesson_id)).length },
    exercises: { total: exTotal[0].n, attempted: latest.length, accuracy: max ? Math.round((score / max) * 100) : null, score, max },
    seconds: prog.reduce((a, p) => a + p.seconds, 0),
    week: weekly,
    writing: writing[0]
  });
});

// GET /api/courses/:courseId/search?q=
router.get('/:courseId/search', requireAuth, withCourse(), async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const staff = isStaff(req.user);
  const { rows } = await query(
    `SELECT l.id, l.title, m.title AS module_title, m.label AS module_label,
            position(lower($2) in lower(l.search_text)) AS pos, l.search_text
     FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
     WHERE l.course_id = $1 ${staff ? '' : 'AND l.published AND m.published'}
       AND (l.search_text ILIKE '%' || $2 || '%' OR l.title ILIKE '%' || $2 || '%')
     ORDER BY (l.title ILIKE '%' || $2 || '%') DESC, m.sort, l.sort LIMIT 40`,
    [req.course.id, q.replace(/[%_]/g, '')]
  );
  res.json(rows.map(r => {
    const i = Math.max(0, r.pos - 1);
    const start = Math.max(0, i - 60);
    const snippet = (start > 0 ? '…' : '') + r.search_text.slice(start, i + q.length + 90) + '…';
    return { id: r.id, title: r.title, module_title: r.module_title, module_label: r.module_label, snippet };
  }));
});

// GET /api/courses/:courseId/bookmarks  and  /notes
router.get('/:courseId/bookmarks', requireAuth, withCourse(), async (req, res) => {
  const { rows } = await query(
    `SELECT b.lesson_id, b.created_at, l.title, m.title AS module_title FROM course_bookmarks b
     JOIN course_lessons l ON l.id = b.lesson_id JOIN course_modules m ON m.id = l.module_id
     WHERE b.user_id = $1 AND b.course_id = $2 ORDER BY m.sort, l.sort`, [req.user.userId, req.course.id]);
  res.json(rows);
});
router.get('/:courseId/notes', requireAuth, withCourse(), async (req, res) => {
  const { rows } = await query(
    `SELECT n.lesson_id, n.body, n.updated_at, l.title, m.title AS module_title FROM course_notes n
     JOIN course_lessons l ON l.id = n.lesson_id JOIN course_modules m ON m.id = l.module_id
     WHERE n.user_id = $1 AND n.course_id = $2 AND length(trim(n.body)) > 0 ORDER BY m.sort, l.sort`, [req.user.userId, req.course.id]);
  res.json(rows);
});

// GET /api/courses/:courseId/lessons/:lessonId — content + my state for this lesson.
router.get('/:courseId/lessons/:lessonId', requireAuth, withCourse(), async (req, res) => {
  const lesson = await loadLesson(req, req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  const uid = req.user.userId;
  if (trial.isGuest(req.user)) query('INSERT INTO trial_usage (user_id, area, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [uid, 'course_lessons', String(lesson.id)]).catch(() => {});
  const lessons = await visibleLessons(req.course, req.user);
  const idx = lessons.findIndex(l => l.id === lesson.id);
  const refs = (lesson.blocks || []).filter(b => b.type === 'exercise').map(b => b.ref);
  const [{ rows: exRows }, { rows: note }, { rows: bm }, { rows: prog }] = await Promise.all([
    query('SELECT * FROM course_exercises WHERE course_id = $1 AND key = ANY($2::text[])', [req.course.id, refs]),
    query('SELECT body, updated_at FROM course_notes WHERE user_id = $1 AND lesson_id = $2', [uid, lesson.id]),
    query('SELECT 1 FROM course_bookmarks WHERE user_id = $1 AND lesson_id = $2', [uid, lesson.id]),
    query('SELECT completed_at, seconds FROM course_lesson_progress WHERE user_id = $1 AND lesson_id = $2', [uid, lesson.id])
  ]);
  const exIds = exRows.map(e => e.id);
  const { rows: attempts } = exIds.length ? await query(
    `SELECT a.id, a.exercise_id, a.status, a.version, a.answers, a.score, a.max_score, a.result, a.feedback, a.reviewed_at,
            a.submitted_at, a.updated_at, a.writing_attempt_id,
            r.status AS review_status, r.overall_band, r.task1_band, r.task2_band, r.tasks AS review_tasks, (r.audio_key IS NOT NULL) AS review_has_audio
     FROM course_attempts a LEFT JOIN writing_reviews r ON r.attempt_id = a.writing_attempt_id
     WHERE a.user_id = $1 AND a.exercise_id = ANY($2::int[])
     ORDER BY a.exercise_id, a.version DESC, a.updated_at DESC`, [uid, exIds]) : { rows: [] };

  // Record the visit (not for staff previews).
  if (!isStaff(req.user)) {
    await query(
      `INSERT INTO course_lesson_progress (user_id, lesson_id, course_id) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, lesson_id) DO UPDATE SET last_viewed_at = now()`, [uid, lesson.id, req.course.id]);
    await query(
      `INSERT INTO course_enrollment_state (user_id, course_id, last_lesson_id) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, course_id) DO UPDATE SET last_lesson_id = EXCLUDED.last_lesson_id, updated_at = now()`, [uid, req.course.id, lesson.id]);
  }

  const exercises = exRows.map(e => {
    const mine = attempts.filter(a => a.exercise_id === e.id).map(a => {
      const published = a.review_status === 'published';
      return {
        id: a.id, status: a.status, version: a.version, answers: a.answers, score: a.score, max_score: a.max_score,
        result: a.result, feedback: a.feedback, reviewed_at: a.reviewed_at, submitted_at: a.submitted_at, updated_at: a.updated_at,
        writing_attempt_id: a.writing_attempt_id,
        review: published ? { overall_band: a.overall_band, task1_band: a.task1_band, task2_band: a.task2_band,
          criteria: { task1: a.review_tasks?.task1?.criteria || null, task2: a.review_tasks?.task2?.criteria || null }, has_audio: a.review_has_audio } : null
      };
    });
    const ex = publicExercise(e);
    // Show the answer key only after this student's attempt has been marked.
    const marked = mine.find(a => a.status === 'marked' || a.status === 'reviewed');
    if (marked && e.type === 'order') ex.answer_key = e.data.answer_key || null;
    if (marked && e.type === 'short') ex.answers = (e.data.items || []).map(it => it.answers || null);
    if (marked && e.type === 'choice') ex.choice_key = (e.data.questions || []).map(q => q.correct);
    return { ...ex, attempts: mine };
  });

  res.json({
    id: lesson.id, title: lesson.title, minutes: lesson.minutes, published: lesson.published,
    module: { id: lesson.module_id, title: lesson.module_title, label: lesson.module_label },
    blocks: lesson.blocks, exercises,
    position: { index: idx + 1, total: lessons.length },
    prev: idx > 0 ? { id: lessons[idx - 1].id, title: lessons[idx - 1].title } : null,
    next: idx >= 0 && idx < lessons.length - 1 ? { id: lessons[idx + 1].id, title: lessons[idx + 1].title } : null,
    note: note[0]?.body || '', note_updated_at: note[0]?.updated_at || null,
    bookmarked: !!bm[0], completed: !!prog[0]?.completed_at, seconds: prog[0]?.seconds || 0
  });
});

// POST /api/courses/:courseId/lessons/:lessonId/time  { seconds, timer_running }
// Active reading time, sent by the lesson page about once a minute.
router.post('/:courseId/lessons/:lessonId/time', requireAuth, withCourse(), async (req, res) => {
  if (isStaff(req.user)) return res.json({ ok: true });
  const lesson = await loadLesson(req, req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  const secs = Math.max(0, Math.min(300, Math.round(Number(req.body?.seconds) || 0)));
  if (!secs) return res.json({ ok: true });
  const uid = req.user.userId;
  await query(
    `INSERT INTO course_lesson_progress (user_id, lesson_id, course_id, seconds) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, lesson_id) DO UPDATE SET seconds = course_lesson_progress.seconds + EXCLUDED.seconds, last_viewed_at = now()`,
    [uid, lesson.id, req.course.id, secs]);
  // Count it as study time — unless the Pomodoro timer is already running (it logs its own time).
  if (!req.body?.timer_running) {
    const { rows } = await query(
      `UPDATE study_sessions SET seconds = LEAST(14400, seconds + $1), ended_at = now()
       WHERE id = (SELECT id FROM study_sessions WHERE user_id = $2 AND course_id = $3 AND ended_at > now() - interval '3 minutes'
                   ORDER BY ended_at DESC LIMIT 1) RETURNING id`, [secs, uid, req.course.id]);
    if (!rows[0]) {
      await query(
        `INSERT INTO study_sessions (user_id, skill, seconds, started_at, ended_at, course_id, lesson_id)
         VALUES ($1, 'writing', $2::int, now() - ($2::int * interval '1 second'), now(), $3, $4)`, [uid, secs, req.course.id, lesson.id]);
    }
  }
  res.json({ ok: true });
});

// PUT /api/courses/:courseId/lessons/:lessonId/complete  { completed }
router.put('/:courseId/lessons/:lessonId/complete', requireAuth, withCourse(), async (req, res) => {
  const lesson = await loadLesson(req, req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  if (isStaff(req.user)) return res.json({ ok: true, completed: !!req.body?.completed });
  const done = req.body?.completed !== false;
  await query(
    `INSERT INTO course_lesson_progress (user_id, lesson_id, course_id, completed_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, lesson_id) DO UPDATE SET completed_at = EXCLUDED.completed_at, last_viewed_at = now()`,
    [req.user.userId, lesson.id, req.course.id, done ? new Date() : null]);
  res.json({ ok: true, completed: done });
});

// PUT/DELETE /api/courses/:courseId/lessons/:lessonId/bookmark
router.put('/:courseId/lessons/:lessonId/bookmark', requireAuth, withCourse(), async (req, res) => {
  const lesson = await loadLesson(req, req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  await query('INSERT INTO course_bookmarks (user_id, lesson_id, course_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [req.user.userId, lesson.id, req.course.id]);
  res.json({ ok: true, bookmarked: true });
});
router.delete('/:courseId/lessons/:lessonId/bookmark', requireAuth, withCourse(), async (req, res) => {
  await query('DELETE FROM course_bookmarks WHERE user_id = $1 AND lesson_id = $2 AND course_id = $3', [req.user.userId, req.params.lessonId, req.course.id]);
  res.json({ ok: true, bookmarked: false });
});

// PUT /api/courses/:courseId/lessons/:lessonId/note  { body }
router.put('/:courseId/lessons/:lessonId/note', requireAuth, withCourse(), async (req, res) => {
  const lesson = await loadLesson(req, req.params.lessonId);
  if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
  const body = String(req.body?.body ?? '').slice(0, 20000);
  const { rows } = await query(
    `INSERT INTO course_notes (user_id, lesson_id, course_id, body) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, lesson_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now() RETURNING updated_at`,
    [req.user.userId, lesson.id, req.course.id, body]);
  res.json({ ok: true, updated_at: rows[0].updated_at });
});

// Exercise of req.course that sits in a lesson the user may open.
async function loadExercise(req, exId) {
  const { rows } = await query('SELECT * FROM course_exercises WHERE id = $1 AND course_id = $2', [exId, req.course.id]);
  const ex = rows[0];
  if (!ex) return null;
  if (ex.lesson_id) {
    const lesson = await loadLesson(req, ex.lesson_id);
    if (!lesson) return null;
  } else if (!isStaff(req.user)) return null;
  return ex;
}

function cleanAnswers(ex, a) {
  a = a && typeof a === 'object' ? a : {};
  if (ex.type === 'short') {
    const items = (ex.data.items || []);
    return { items: items.map((it, i) => Array.from({ length: it.inputs || 1 }, (_, j) => String(a.items?.[i]?.[j] ?? '').slice(0, 4000))) };
  }
  if (ex.type === 'order') return { order: (Array.isArray(a.order) ? a.order : []).slice(0, 50).map(Number).filter(n => Number.isInteger(n)) };
  if (ex.type === 'choice') return { choices: (Array.isArray(a.choices) ? a.choices : []).slice(0, 200).map(v => (v === null || v === '' ? null : Number(v))) };
  if (ex.type === 'writing') return { text: String(a.text ?? '').slice(0, 20000) };
  return {};
}

// PUT /api/courses/:courseId/exercises/:exId/draft  { answers } — autosave unfinished work.
router.put('/:courseId/exercises/:exId/draft', requireAuth, withCourse(), async (req, res) => {
  if (isStaff(req.user)) return res.json({ ok: true, preview: true });
  const ex = await loadExercise(req, req.params.exId);
  if (!ex) return res.status(404).json({ error: 'Exercise not found' });
  const answers = cleanAnswers(ex, req.body?.answers);
  const { rows } = await query(
    `UPDATE course_attempts SET answers = $1, updated_at = now() WHERE user_id = $2 AND exercise_id = $3 AND status = 'draft' RETURNING id, updated_at`,
    [JSON.stringify(answers), req.user.userId, ex.id]);
  if (rows[0]) return res.json({ ok: true, id: rows[0].id, updated_at: rows[0].updated_at });
  const { rows: ins } = await query(
    `INSERT INTO course_attempts (user_id, exercise_id, course_id, lesson_id, status, answers) VALUES ($1, $2, $3, $4, 'draft', $5) RETURNING id, updated_at`,
    [req.user.userId, ex.id, req.course.id, ex.lesson_id, JSON.stringify(answers)]);
  res.json({ ok: true, id: ins[0].id, updated_at: ins[0].updated_at });
});

const countWords = s => (String(s || '').trim().match(/\S+/g) || []).length;

// POST /api/courses/:courseId/exercises/:exId/submit  { answers }
router.post('/:courseId/exercises/:exId/submit', requireAuth, withCourse(), async (req, res) => {
  if (isStaff(req.user)) return res.status(400).json({ error: 'Preview mode: staff answers are not saved.' });
  const ex = await loadExercise(req, req.params.exId);
  if (!ex) return res.status(404).json({ error: 'Exercise not found' });
  const uid = req.user.userId;
  const answers = cleanAnswers(ex, req.body?.answers);
  const { rows: prev } = await query(
    "SELECT * FROM course_attempts WHERE user_id = $1 AND exercise_id = $2 AND status <> 'draft' ORDER BY version DESC LIMIT 1", [uid, ex.id]);
  const version = (prev[0]?.version || 0) + 1;

  if (ex.type === 'writing') {
    if (trial.isGuest(req.user)) return res.status(403).json(trial.SIGNUP('Create a free account to send your writing to your teacher — your answer is kept as a draft.'));
    const text = answers.text.trim();
    const words = countWords(text);
    if (words < 20) return res.status(400).json({ error: 'Write your answer before submitting (at least 20 words).' });
    if (prev[0]?.writing_attempt_id) {
      const { rows: pr } = await query(
        "SELECT a.status, r.status AS review_status FROM attempts a LEFT JOIN writing_reviews r ON r.attempt_id = a.id WHERE a.id = $1",
        [prev[0].writing_attempt_id]);
      if (pr[0] && pr[0].review_status !== 'published' && pr[0].status === 'pending_review') {
        return res.status(400).json({ error: 'Your previous version is still waiting for your teacher. You can rewrite it once it has been corrected.' });
      }
    }
    const task = ex.data.task === 'task2' ? 'task2' : 'task1';
    const detail = task === 'task2' ? { part2: { text, wordCount: words } } : { part1: { text, wordCount: words } };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [wa] } = await client.query(
        `INSERT INTO attempts (user_id, test_id, test_type, status, detail_json, course_exercise_id, parent_attempt_id)
         VALUES ($1, NULL, 'course_writing', 'pending_review', $2, $3, $4) RETURNING id`,
        [uid, JSON.stringify(detail), ex.id, prev[0]?.writing_attempt_id || null]);
      await client.query("DELETE FROM course_attempts WHERE user_id = $1 AND exercise_id = $2 AND status = 'draft'", [uid, ex.id]);
      const { rows: [ca] } = await client.query(
        `INSERT INTO course_attempts (user_id, exercise_id, course_id, lesson_id, status, version, answers, writing_attempt_id, submitted_at)
         VALUES ($1, $2, $3, $4, 'submitted', $5, $6, $7, now()) RETURNING *`,
        [uid, ex.id, req.course.id, ex.lesson_id, version, JSON.stringify({ text }), wa.id]);
      await client.query('COMMIT');
      return res.status(201).json(ca);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally { client.release(); }
  }

  const hasAnything = ex.type === 'short' ? answers.items.some(r => r.some(v => v.trim()))
    : ex.type === 'order' ? answers.order.length > 0 : answers.choices?.some(v => v !== null);
  if (!hasAnything) return res.status(400).json({ error: 'Answer at least one question before submitting.' });
  if (ex.type === 'order' && answers.order.length !== (ex.data.options || []).length) {
    return res.status(400).json({ error: 'Put every sentence in order first.' });
  }
  const m = markExercise(ex, answers);
  const status = m.complete ? 'marked' : 'submitted';
  await query("DELETE FROM course_attempts WHERE user_id = $1 AND exercise_id = $2 AND status = 'draft'", [uid, ex.id]);
  const { rows } = await query(
    `INSERT INTO course_attempts (user_id, exercise_id, course_id, lesson_id, status, version, answers, score, max_score, result, submitted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now()) RETURNING *`,
    [uid, ex.id, req.course.id, ex.lesson_id, status, version, JSON.stringify(answers), m.score, m.max, m.result ? JSON.stringify(m.result) : null]);
  const out = rows[0];
  // Reveal keys now that it's marked.
  if (status === 'marked') {
    if (ex.type === 'order') out.answer_key = ex.data.answer_key;
    if (ex.type === 'short') out.answers_key = (ex.data.items || []).map(it => it.answers || null);
    if (ex.type === 'choice') out.choice_key = (ex.data.questions || []).map(q => q.correct);
  }
  res.status(201).json(out);
});

// GET /api/courses/:courseId/assets/:name — lesson images, only for people with access.
router.get('/:courseId/assets/:name', requireAuth, withCourse(), async (req, res) => {
  const name = req.params.name;
  const { rows } = await query('SELECT storage_key, content_type FROM course_assets WHERE course_id = $1 AND name = $2', [req.course.id, name]);
  res.set('Cache-Control', 'private, max-age=86400');
  if (rows[0]) {
    const { buffer, contentType } = await downloadTestFile(rows[0].storage_key);
    res.set('Content-Type', rows[0].content_type || contentType || 'image/png');
    return res.send(buffer);
  }
  const p = bundledAssetPath(req.course.content_source, name);
  if (!p) return res.status(404).send('Not found');
  const ext = name.split('.').pop().toLowerCase();
  res.set('Content-Type', { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml' }[ext] || 'application/octet-stream');
  res.send(fs.readFileSync(p));
});

// ======================= Admin: content =======================

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || `course-${Date.now()}`;
}

// GET /api/courses/admin/list — every course with headline numbers.
admin.get('/list', ...staffOnly, async (req, res) => {
  const { rows } = await query(
    `SELECT c.*,
       (SELECT COUNT(*) FROM course_modules m WHERE m.course_id = c.id)::int AS module_count,
       (SELECT COUNT(*) FROM course_lessons l WHERE l.course_id = c.id)::int AS lesson_count,
       (SELECT COUNT(*) FROM course_exercises e WHERE e.course_id = c.id)::int AS exercise_count,
       (SELECT COUNT(*) FROM course_access a WHERE a.course_id = c.id AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now()))::int AS student_count,
       (SELECT COUNT(*) FROM course_access_requests r WHERE r.course_id = c.id AND r.status = 'pending')::int AS pending_requests,
       (SELECT COUNT(*) FROM course_attempts t WHERE t.course_id = c.id AND t.status = 'submitted')::int AS awaiting_review
     FROM courses c ORDER BY c.sort, c.id`);
  res.json(rows);
});

// POST /api/courses/admin/courses  { title, subtitle, description, slug }
admin.post('/courses', ...adminOnly, async (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Give the course a title.' });
  let slug = slugify(req.body?.slug || title);
  const { rows: dup } = await query('SELECT 1 FROM courses WHERE slug = $1', [slug]);
  if (dup[0]) slug = `${slug}-${Date.now().toString(36)}`;
  const { rows } = await query(
    'INSERT INTO courses (slug, title, subtitle, author, description, language, published) VALUES ($1, $2, $3, $4, $5, $6, false) RETURNING *',
    [slug, title, req.body?.subtitle || null, req.body?.author || null, req.body?.description || null, req.body?.language || 'ru']);
  res.status(201).json(rows[0]);
});

// PUT /api/courses/admin/courses/:id  { title, subtitle, author, description, published, sort }
admin.put('/courses/:id', ...adminOnly, async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  const c = cur[0];
  // Status: published (open) | coming soon (visible, not openable) | draft (hidden). Publishing clears "coming soon".
  const published = b.published === undefined ? c.published : !!b.published;
  const comingSoon = published ? false : (b.coming_soon === undefined ? c.coming_soon : !!b.coming_soon);
  // free preview lessons: '' / null → use the Free Trial default
  const freeLessons = b.free_lessons === undefined ? c.free_lessons
    : (b.free_lessons === null || b.free_lessons === '' ? null : Math.max(0, Math.min(200, parseInt(b.free_lessons, 10) || 0)));
  const { rows } = await query(
    `UPDATE courses SET title = $1, subtitle = $2, author = $3, description = $4, published = $5, sort = $6, coming_soon = $8, free_lessons = $9, updated_at = now() WHERE id = $7 RETURNING *`,
    [String(b.title ?? c.title).trim() || c.title, b.subtitle ?? c.subtitle, b.author ?? c.author, b.description ?? c.description,
     published, Number.isInteger(b.sort) ? b.sort : c.sort, c.id, comingSoon, freeLessons]);
  res.json(rows[0]);
});

// DELETE /api/courses/admin/courses/:id
admin.delete('/courses/:id', ...adminOnly, async (req, res) => {
  await query("UPDATE attempts SET course_exercise_id = NULL WHERE course_exercise_id IN (SELECT id FROM course_exercises WHERE course_id = $1)", [req.params.id]);
  await query('DELETE FROM courses WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});

// GET /api/courses/admin/courses/:id/structure — modules, lessons and exercise counts.
admin.get('/courses/:id/structure', ...staffOnly, async (req, res) => {
  const { rows: c } = await query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
  if (!c[0]) return res.status(404).json({ error: 'Not found' });
  const [{ rows: modules }, { rows: lessons }, { rows: ex }] = await Promise.all([
    query('SELECT * FROM course_modules WHERE course_id = $1 ORDER BY sort, id', [c[0].id]),
    query('SELECT id, module_id, title, sort, published, minutes, source_page, updated_at FROM course_lessons WHERE course_id = $1 ORDER BY sort, id', [c[0].id]),
    query('SELECT id, lesson_id, type, title FROM course_exercises WHERE course_id = $1', [c[0].id])
  ]);
  res.json({
    course: c[0],
    modules: modules.map(m => ({ ...m, lessons: lessons.filter(l => l.module_id === m.id).map(l => ({ ...l, exercises: ex.filter(e => e.lesson_id === l.id) })) }))
  });
});

// Modules
admin.post('/courses/:id/modules', ...adminOnly, async (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Give the module a title.' });
  const { rows: mx } = await query('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM course_modules WHERE course_id = $1', [req.params.id]);
  const { rows } = await query('INSERT INTO course_modules (course_id, label, title, sort, published) VALUES ($1, $2, $3, $4, false) RETURNING *',
    [req.params.id, req.body?.label || null, title, mx[0].s]);
  res.status(201).json(rows[0]);
});
admin.put('/modules/:id', ...adminOnly, async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM course_modules WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {}; const m = cur[0];
  const { rows } = await query('UPDATE course_modules SET label = $1, title = $2, published = $3 WHERE id = $4 RETURNING *',
    [b.label ?? m.label, String(b.title ?? m.title).trim() || m.title, b.published === undefined ? m.published : !!b.published, m.id]);
  res.json(rows[0]);
});
admin.delete('/modules/:id', ...adminOnly, async (req, res) => {
  await query('DELETE FROM course_modules WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});
// POST /api/courses/admin/modules/:id/merge  { into } — move every lesson of this
// module to the end of module `into` (same course), then delete this module.
admin.post('/modules/:id/merge', ...adminOnly, async (req, res) => {
  const { rows: [src] } = await query('SELECT * FROM course_modules WHERE id = $1', [req.params.id]);
  const { rows: [dst] } = await query('SELECT * FROM course_modules WHERE id = $1', [req.body?.into]);
  if (!src || !dst || src.course_id !== dst.course_id || src.id === dst.id) return res.status(400).json({ error: 'Choose two modules of the same course.' });
  const { rows: [{ n }] } = await query('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM course_lessons WHERE module_id = $1', [dst.id]);
  const { rows: lessons } = await query('SELECT id FROM course_lessons WHERE module_id = $1 ORDER BY sort, id', [src.id]);
  let next = Number(n);
  for (const l of lessons) await query('UPDATE course_lessons SET module_id = $1, sort = $2, updated_at = now() WHERE id = $3', [dst.id, next++, l.id]);
  await query('DELETE FROM course_modules WHERE id = $1', [src.id]);
  res.json({ ok: true, moved: lessons.length });
});

admin.post('/courses/:id/modules/reorder', ...adminOnly, async (req, res) => {
  const ids = (req.body?.ids || []).map(Number);
  for (let i = 0; i < ids.length; i++) await query('UPDATE course_modules SET sort = $1 WHERE id = $2 AND course_id = $3', [i, ids[i], req.params.id]);
  res.json({ ok: true });
});

// Lessons
admin.post('/modules/:id/lessons', ...adminOnly, async (req, res) => {
  const { rows: m } = await query('SELECT * FROM course_modules WHERE id = $1', [req.params.id]);
  if (!m[0]) return res.status(404).json({ error: 'Module not found' });
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Give the lesson a title.' });
  const { rows: mx } = await query('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM course_lessons WHERE module_id = $1', [m[0].id]);
  const { rows } = await query(
    `INSERT INTO course_lessons (course_id, module_id, title, sort, published, blocks, search_text, minutes) VALUES ($1, $2, $3, $4, false, '[]', $3, 2) RETURNING *`,
    [m[0].course_id, m[0].id, title, mx[0].s]);
  res.status(201).json(rows[0]);
});

admin.get('/lessons/:id', ...staffOnly, async (req, res) => {
  const { rows } = await query('SELECT * FROM course_lessons WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  const { rows: ex } = await query('SELECT * FROM course_exercises WHERE course_id = $1 AND (lesson_id = $2 OR key = ANY($3::text[])) ORDER BY id',
    [rows[0].course_id, rows[0].id, (rows[0].blocks || []).filter(b => b.type === 'exercise').map(b => b.ref)]);
  res.json({ ...rows[0], exercises: ex });
});

const BLOCK_TYPES = new Set(['p', 'h3', 'label', 'list', 'callout', 'examples', 'table', 'image', 'exercise', 'lines', 'divider']);
function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return null;
  const out = [];
  for (const b of blocks.slice(0, 2000)) {
    if (!b || typeof b !== 'object' || !BLOCK_TYPES.has(b.type)) continue;
    out.push(JSON.parse(JSON.stringify(b)));
  }
  return out;
}

async function refreshSearch(lessonId) {
  const { rows } = await query('SELECT * FROM course_lessons WHERE id = $1', [lessonId]);
  const l = rows[0]; if (!l) return;
  const refs = (l.blocks || []).filter(b => b.type === 'exercise').map(b => b.ref);
  const { rows: ex } = await query('SELECT title, data FROM course_exercises WHERE course_id = $1 AND key = ANY($2::text[])', [l.course_id, refs]);
  const text = [l.title, blocksText(l.blocks), ...ex.map(exerciseText)].join(' ');
  await query('UPDATE course_lessons SET search_text = $1, minutes = $2 WHERE id = $3', [text, estimateMinutes(text), l.id]);
}

// PUT /api/courses/admin/lessons/:id  { title, blocks, published, module_id }
admin.put('/lessons/:id', ...adminOnly, async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM course_lessons WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const l = cur[0]; const b = req.body || {};
  let blocks = l.blocks;
  if (b.blocks !== undefined) { blocks = cleanBlocks(b.blocks); if (!blocks) return res.status(400).json({ error: 'Invalid content.' }); }
  let moduleId = l.module_id;
  if (b.module_id && Number(b.module_id) !== l.module_id) {
    const { rows: m } = await query('SELECT id FROM course_modules WHERE id = $1 AND course_id = $2', [b.module_id, l.course_id]);
    if (!m[0]) return res.status(400).json({ error: 'Module not found in this course.' });
    moduleId = m[0].id;
  }
  const { rows } = await query(
    'UPDATE course_lessons SET title = $1, blocks = $2, published = $3, module_id = $4, updated_at = now() WHERE id = $5 RETURNING *',
    [String(b.title ?? l.title).trim() || l.title, JSON.stringify(blocks), b.published === undefined ? l.published : !!b.published, moduleId, l.id]);
  await refreshSearch(l.id);
  res.json(rows[0]);
});
admin.delete('/lessons/:id', ...adminOnly, async (req, res) => {
  await query('DELETE FROM course_lessons WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
});
admin.post('/modules/:id/lessons/reorder', ...adminOnly, async (req, res) => {
  const ids = (req.body?.ids || []).map(Number);
  for (let i = 0; i < ids.length; i++) await query('UPDATE course_lessons SET sort = $1, module_id = $2 WHERE id = $3', [i, req.params.id, ids[i]]);
  res.json({ ok: true });
});

// Exercises
function cleanExercise(type, data) {
  const d = data && typeof data === 'object' ? data : {};
  const blocks = x => cleanBlocks(x) || [];
  const out = { intro: blocks(d.intro), after: blocks(d.after) };
  if (type === 'short') {
    out.items = (Array.isArray(d.items) ? d.items : []).slice(0, 200).map(it => {
      const inputs = Math.max(1, Math.min(10, parseInt(it.inputs, 10) || 1));
      return {
        prompt: blocks(it.prompt), inputs, rows: Math.max(1, Math.min(20, parseInt(it.rows, 10) || 2)),
        answers: Array.from({ length: inputs }, (_, j) => (Array.isArray(it.answers?.[j]) ? it.answers[j] : []).map(s => String(s).trim()).filter(Boolean).slice(0, 20))
      };
    });
    if (!out.items.length) return { error: 'Add at least one question.' };
  } else if (type === 'order') {
    out.options = (Array.isArray(d.options) ? d.options : []).map(s => String(s).trim()).filter(Boolean).slice(0, 50);
    if (out.options.length < 2) return { error: 'Add at least two sentences to order.' };
    const key = Array.isArray(d.answer_key) ? d.answer_key.map(Number) : null;
    out.answer_key = key && key.length === out.options.length && new Set(key).size === key.length && key.every(k => k >= 0 && k < out.options.length) ? key : out.options.map((_, i) => i);
  } else if (type === 'choice') {
    out.questions = (Array.isArray(d.questions) ? d.questions : []).slice(0, 200).map(q => {
      const options = (Array.isArray(q.options) ? q.options : []).map(s => String(s).trim()).filter(Boolean).slice(0, 10);
      const correct = Math.max(0, Math.min(options.length - 1, parseInt(q.correct, 10) || 0));
      return { prompt: String(q.prompt || '').slice(0, 2000), options, correct };
    }).filter(q => q.options.length >= 2);
    if (!out.questions.length) return { error: 'Add at least one question with two options.' };
  } else if (type === 'writing') {
    out.prompt = blocks(d.prompt);
    out.task = d.task === 'task2' ? 'task2' : 'task1';
    out.min_words = Math.max(0, Math.min(1000, parseInt(d.min_words, 10) || 0));
  } else {
    return { error: 'Unknown exercise type' };
  }
  return { data: out };
}

// POST /api/courses/admin/lessons/:id/exercises  { type, title, data } — creates and appends to the lesson.
admin.post('/lessons/:id/exercises', ...adminOnly, async (req, res) => {
  const { rows: l } = await query('SELECT * FROM course_lessons WHERE id = $1', [req.params.id]);
  if (!l[0]) return res.status(404).json({ error: 'Lesson not found' });
  const type = req.body?.type;
  const r = cleanExercise(type, req.body?.data);
  if (r.error) return res.status(400).json({ error: r.error });
  const key = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const { rows } = await query(
    'INSERT INTO course_exercises (course_id, lesson_id, key, type, title, data) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [l[0].course_id, l[0].id, key, type, String(req.body?.title || '').trim() || 'Практика', JSON.stringify(r.data)]);
  const blocks = [...(l[0].blocks || []), { type: 'exercise', ref: key }];
  await query('UPDATE course_lessons SET blocks = $1, updated_at = now() WHERE id = $2', [JSON.stringify(blocks), l[0].id]);
  await refreshSearch(l[0].id);
  res.status(201).json(rows[0]);
});

admin.put('/exercises/:id', ...adminOnly, async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM course_exercises WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const type = req.body?.type || cur[0].type;
  const r = cleanExercise(type, req.body?.data ?? cur[0].data);
  if (r.error) return res.status(400).json({ error: r.error });
  const { rows } = await query('UPDATE course_exercises SET type = $1, title = $2, data = $3, updated_at = now() WHERE id = $4 RETURNING *',
    [type, String(req.body?.title ?? cur[0].title).trim(), JSON.stringify(r.data), cur[0].id]);
  if (cur[0].lesson_id) await refreshSearch(cur[0].lesson_id);
  res.json(rows[0]);
});

admin.delete('/exercises/:id', ...adminOnly, async (req, res) => {
  const { rows } = await query('SELECT * FROM course_exercises WHERE id = $1', [req.params.id]);
  const ex = rows[0];
  if (!ex) return res.json({ ok: true });
  if (ex.lesson_id) {
    const { rows: l } = await query('SELECT blocks FROM course_lessons WHERE id = $1', [ex.lesson_id]);
    if (l[0]) await query('UPDATE course_lessons SET blocks = $1 WHERE id = $2', [JSON.stringify((l[0].blocks || []).filter(b => !(b.type === 'exercise' && b.ref === ex.key))), ex.lesson_id]);
  }
  await query('UPDATE attempts SET course_exercise_id = NULL WHERE course_exercise_id = $1', [ex.id]);
  await query('DELETE FROM course_exercises WHERE id = $1', [ex.id]);
  if (ex.lesson_id) await refreshSearch(ex.lesson_id);
  res.json({ ok: true });
});

// POST /api/courses/admin/courses/:id/assets — upload an image for lesson content.
admin.post('/courses/:id/assets', ...adminOnly, uploadImage.single('image'), async (req, res) => {
  if (!req.file || !/^image\/(png|jpe?g|webp|gif)$/.test(req.file.mimetype)) return res.status(400).json({ error: 'Upload a PNG, JPG, WebP or GIF image.' });
  const safe = (req.file.originalname || 'image').replace(/[^\w.-]/g, '_').slice(-60);
  const name = `u${Date.now().toString(36)}-${safe}`;
  const { key } = await uploadTestFile(req.file.buffer, `course-${req.params.id}-${name}`, req.file.mimetype);
  await query('INSERT INTO course_assets (course_id, name, storage_key, content_type) VALUES ($1, $2, $3, $4)', [req.params.id, name, key, req.file.mimetype]);
  res.status(201).json({ name });
});

// ======================= Admin: access =======================

// GET /api/courses/admin/courses/:id/access — every student with their status + requests.
admin.get('/courses/:id/access', ...adminOnly, async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.name, u.username, u.email,
            a.granted_at, a.expires_at, a.revoked_at, a.note, (a.user_id IS NOT NULL AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now())) AS active,
            r.id AS request_id, r.status AS request_status, r.message AS request_message, r.created_at AS requested_at
     FROM users u
     LEFT JOIN course_access a ON a.user_id = u.id AND a.course_id = $1
     LEFT JOIN LATERAL (SELECT * FROM course_access_requests x WHERE x.user_id = u.id AND x.course_id = $1 ORDER BY x.created_at DESC LIMIT 1) r ON true
     WHERE u.role = 'student'
     ORDER BY (r.status = 'pending') DESC NULLS LAST, active DESC, u.name`, [req.params.id]);
  res.json(rows);
});

async function grant(courseId, userId, by, expiresAt, note) {
  await query(
    `INSERT INTO course_access (course_id, user_id, granted_by, expires_at, note) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (course_id, user_id) DO UPDATE SET granted_by = EXCLUDED.granted_by, granted_at = now(), expires_at = EXCLUDED.expires_at,
       revoked_at = NULL, note = EXCLUDED.note`, [courseId, userId, by, expiresAt, note]);
  await query(
    "UPDATE course_access_requests SET status = 'approved', decided_by = $1, decided_at = now() WHERE course_id = $2 AND user_id = $3 AND status = 'pending'",
    [by, courseId, userId]);
}

function parseExpiry(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

// PUT /api/courses/admin/courses/:id/access/:userId  { expires_at, note } — grant or update.
admin.put('/courses/:id/access/:userId', ...adminOnly, async (req, res) => {
  const course = await findCourse(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  const { rows: u } = await query("SELECT id FROM users WHERE id = $1 AND role = 'student'", [req.params.userId]);
  if (!u[0]) return res.status(404).json({ error: 'Student not found' });
  const exp = parseExpiry(req.body?.expires_at);
  if (exp === undefined) return res.status(400).json({ error: 'Invalid expiry date.' });
  if (exp && exp < new Date()) return res.status(400).json({ error: 'The expiry date is in the past.' });
  const { rows: before } = await query('SELECT (' + ACTIVE_SQL + ') AS active FROM course_access WHERE course_id = $1 AND user_id = $2', [course.id, u[0].id]);
  await grant(course.id, u[0].id, req.user.userId, exp, String(req.body?.note || '').slice(0, 500) || null);
  if (!before[0]?.active) {
    await notify(req.user.userId, u[0].id,
      `You now have access to the course "${course.title}"${exp ? ` until ${exp.toISOString().slice(0, 10)}` : ''}.`, `/courses/${course.slug}`);
  }
  res.json({ ok: true });
});

// DELETE /api/courses/admin/courses/:id/access/:userId — revoke (progress is kept).
admin.delete('/courses/:id/access/:userId', ...adminOnly, async (req, res) => {
  await query('UPDATE course_access SET revoked_at = now() WHERE course_id = $1 AND user_id = $2 AND revoked_at IS NULL', [req.params.id, req.params.userId]);
  res.json({ ok: true });
});

// PUT /api/courses/admin/requests/:id  { action: 'approve'|'decline', expires_at, note }
admin.put('/requests/:id', ...adminOnly, async (req, res) => {
  const { rows } = await query('SELECT * FROM course_access_requests WHERE id = $1', [req.params.id]);
  const r = rows[0];
  if (!r) return res.status(404).json({ error: 'Not found' });
  const course = await findCourse(r.course_id);
  const note = String(req.body?.note || '').slice(0, 500) || null;
  if (req.body?.action === 'approve') {
    const exp = parseExpiry(req.body?.expires_at);
    if (exp === undefined) return res.status(400).json({ error: 'Invalid expiry date.' });
    await grant(r.course_id, r.user_id, req.user.userId, exp, note);
    await notify(req.user.userId, r.user_id, `Your request for "${course.title}" was approved — you can start the course now.`, `/courses/${course.slug}`);
    return res.json({ ok: true });
  }
  if (req.body?.action === 'decline') {
    await query("UPDATE course_access_requests SET status = 'declined', admin_note = $1, decided_by = $2, decided_at = now() WHERE id = $3", [note, req.user.userId, r.id]);
    await notify(req.user.userId, r.user_id, `Your request for "${course.title}" wasn't approved.${note ? ` ${note}` : ''}`, `/courses/${course.slug}`);
    return res.json({ ok: true });
  }
  res.status(400).json({ error: 'Unknown action' });
});

// ======================= Admin: progress & submissions =======================

// GET /api/courses/admin/courses/:id/progress — every student who has (or had) access.
admin.get('/courses/:id/progress', ...staffOnly, async (req, res) => {
  const cid = Number(req.params.id);
  const { rows: lessons } = await query(
    'SELECT l.id FROM course_lessons l JOIN course_modules m ON m.id = l.module_id WHERE l.course_id = $1 AND l.published AND m.published', [cid]);
  const lessonIds = lessons.map(l => l.id);
  const { rows: exTotal } = await query('SELECT COUNT(*)::int n FROM course_exercises WHERE course_id = $1 AND lesson_id = ANY($2::int[])', [cid, lessonIds]);
  const { rows } = await query(
    `SELECT u.id, u.name, u.username,
            a.expires_at, a.revoked_at, (a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now())) AS active,
            (SELECT COUNT(*) FROM course_lesson_progress p WHERE p.user_id = u.id AND p.course_id = $1 AND p.completed_at IS NOT NULL AND p.lesson_id = ANY($2::int[]))::int AS completed,
            (SELECT COALESCE(SUM(seconds), 0) FROM course_lesson_progress p WHERE p.user_id = u.id AND p.course_id = $1)::int AS seconds,
            (SELECT MAX(last_viewed_at) FROM course_lesson_progress p WHERE p.user_id = u.id AND p.course_id = $1) AS last_active,
            (SELECT COUNT(DISTINCT exercise_id) FROM course_attempts t WHERE t.user_id = u.id AND t.course_id = $1 AND t.status <> 'draft')::int AS exercises_done,
            (SELECT COUNT(*) FROM course_attempts t WHERE t.user_id = u.id AND t.course_id = $1 AND t.status = 'submitted')::int AS awaiting,
            (SELECT ROUND(100.0 * SUM(score) / NULLIF(SUM(max_score), 0)) FROM (
               SELECT DISTINCT ON (exercise_id) score, max_score FROM course_attempts t
               WHERE t.user_id = u.id AND t.course_id = $1 AND t.status <> 'draft' AND t.max_score IS NOT NULL ORDER BY exercise_id, version DESC) z)::int AS accuracy,
            s.last_lesson_id, (SELECT title FROM course_lessons WHERE id = s.last_lesson_id) AS last_lesson_title
     FROM course_access a JOIN users u ON u.id = a.user_id
     LEFT JOIN course_enrollment_state s ON s.user_id = u.id AND s.course_id = $1
     WHERE a.course_id = $1
     ORDER BY active DESC, completed DESC, u.name`, [cid, lessonIds]);
  const total = lessonIds.length;
  res.json({
    total_lessons: total, total_exercises: exTotal[0].n,
    students: rows.map(r => ({ ...r, percent: total ? Math.round((r.completed / total) * 100) : 0 })),
    completion_rate: rows.length ? Math.round(rows.reduce((a, r) => a + (total ? r.completed / total : 0), 0) / rows.length * 100) : 0
  });
});

// GET /api/courses/admin/courses/:id/students/:userId — one student's lesson-by-lesson record.
admin.get('/courses/:id/students/:userId', ...staffOnly, async (req, res) => {
  const cid = Number(req.params.id); const uid = Number(req.params.userId);
  const { rows: user } = await query('SELECT id, name, username FROM users WHERE id = $1', [uid]);
  if (!user[0]) return res.status(404).json({ error: 'Not found' });
  const [{ rows: lessons }, { rows: prog }, { rows: attempts }] = await Promise.all([
    query(`SELECT l.id, l.title, m.title AS module_title, m.label AS module_label FROM course_lessons l JOIN course_modules m ON m.id = l.module_id
           WHERE l.course_id = $1 ORDER BY m.sort, l.sort`, [cid]),
    query('SELECT * FROM course_lesson_progress WHERE user_id = $1 AND course_id = $2', [uid, cid]),
    query(`SELECT t.id, t.exercise_id, t.status, t.version, t.score, t.max_score, t.submitted_at, t.updated_at, t.feedback, t.writing_attempt_id,
                  e.title AS exercise_title, e.type, e.lesson_id, r.status AS review_status, r.overall_band
           FROM course_attempts t JOIN course_exercises e ON e.id = t.exercise_id LEFT JOIN writing_reviews r ON r.attempt_id = t.writing_attempt_id
           WHERE t.user_id = $1 AND t.course_id = $2 ORDER BY t.updated_at DESC`, [uid, cid])
  ]);
  const p = Object.fromEntries(prog.map(x => [x.lesson_id, x]));
  res.json({
    student: user[0],
    lessons: lessons.map(l => ({ ...l, completed_at: p[l.id]?.completed_at || null, seconds: p[l.id]?.seconds || 0, last_viewed_at: p[l.id]?.last_viewed_at || null })),
    attempts
  });
});

// GET /api/courses/admin/courses/:id/submissions?status=submitted|reviewed|all
admin.get('/courses/:id/submissions', ...staffOnly, async (req, res) => {
  const st = req.query.status || 'submitted';
  const { rows } = await query(
    `SELECT t.id, t.user_id, t.exercise_id, t.status, t.version, t.answers, t.score, t.max_score, t.result, t.feedback, t.submitted_at, t.reviewed_at,
            t.writing_attempt_id, u.name AS student_name, e.title AS exercise_title, e.type, e.data AS exercise_data, l.title AS lesson_title, l.id AS lesson_id,
            r.status AS review_status, r.overall_band
     FROM course_attempts t JOIN users u ON u.id = t.user_id JOIN course_exercises e ON e.id = t.exercise_id
     LEFT JOIN course_lessons l ON l.id = t.lesson_id LEFT JOIN writing_reviews r ON r.attempt_id = t.writing_attempt_id
     WHERE t.course_id = $1 AND t.status <> 'draft' AND u.role <> 'guest' ${st === 'all' ? '' : 'AND t.status = $2'}
     ORDER BY t.submitted_at ${st === 'submitted' ? 'ASC' : 'DESC'} LIMIT 300`,
    st === 'all' ? [req.params.id] : [req.params.id, st]);
  res.json(rows.map(({ exercise_data, ...r }) => ({
    ...r,
    items: r.type === 'short' ? (exercise_data.items || []).map(it => ({ prompt: it.prompt, inputs: it.inputs, answers: it.answers || null })) : undefined,
    options: r.type === 'order' ? exercise_data.options : undefined
  })));
});

// PUT /api/courses/admin/attempts/:id/feedback  { feedback, marks: [[true,false,…],…] }
admin.put('/attempts/:id/feedback', ...staffOnly, async (req, res) => {
  const { rows } = await query(
    `SELECT t.*, e.type, e.title AS exercise_title, c.slug FROM course_attempts t JOIN course_exercises e ON e.id = t.exercise_id
     JOIN courses c ON c.id = t.course_id WHERE t.id = $1`, [req.params.id]);
  const t = rows[0];
  if (!t || t.status === 'draft') return res.status(404).json({ error: 'Not found' });
  if (t.type === 'writing') return res.status(400).json({ error: 'Writing is assessed in the Correction Studio.' });
  const feedback = String(req.body?.feedback || '').slice(0, 8000);
  let score = t.score; let max = t.max_score; let result = t.result;
  if (Array.isArray(req.body?.marks) && t.type === 'short') {
    const marks = req.body.marks.map(r => (Array.isArray(r) ? r.map(v => (v === true ? true : v === false ? false : null)) : []));
    const flat = marks.flat().filter(v => v !== null);
    score = flat.filter(Boolean).length; max = flat.length || null;
    result = { correct: marks, teacher: true };
  }
  await query(
    `UPDATE course_attempts SET status = 'reviewed', feedback = $1, score = $2, max_score = $3, result = $4, reviewed_by = $5, reviewed_at = now(), updated_at = now() WHERE id = $6`,
    [feedback || null, score, max, result ? JSON.stringify(result) : null, req.user.userId, t.id]);
  await notify(req.user.userId, t.user_id, `Your teacher checked "${t.exercise_title}"${max ? `: ${score}/${max}` : ''}.${feedback ? ' Open it to read the feedback.' : ''}`,
    `/courses/${t.slug}/lessons/${t.lesson_id}?exercise=${t.exercise_id}`);
  res.json({ ok: true });
});

// DELETE /api/courses/admin/exercises/:exId/attempts/:userId — reset one student's attempts on one exercise.
admin.delete('/exercises/:exId/attempts/:userId', ...staffOnly, async (req, res) => {
  const { rows } = await query('SELECT writing_attempt_id FROM course_attempts WHERE exercise_id = $1 AND user_id = $2 AND writing_attempt_id IS NOT NULL',
    [req.params.exId, req.params.userId]);
  await query('DELETE FROM course_attempts WHERE exercise_id = $1 AND user_id = $2', [req.params.exId, req.params.userId]);
  const ids = rows.map(r => r.writing_attempt_id);
  if (ids.length) {
    await query('UPDATE messages SET attempt_id = NULL WHERE attempt_id = ANY($1::int[])', [ids]);
    await query('UPDATE attempts SET parent_attempt_id = NULL WHERE parent_attempt_id = ANY($1::int[])', [ids]);
    await query('DELETE FROM attempts WHERE id = ANY($1::int[])', [ids]);
  }
  res.json({ ok: true });
});

module.exports = router;
