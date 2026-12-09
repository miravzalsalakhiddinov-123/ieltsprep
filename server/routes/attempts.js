const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { rawToBand } = require('../lib/bands');
const wrapRouter = require('../lib/wrapRouter');
const { downloadTestFile } = require('../lib/supabaseStorage');
const { classifyTestHtml } = require('../lib/classifyQuestions');
const QT = require('../lib/questionTypes');
const { ensureFeatureSchema } = require('../lib/featureSchema');

const { hasMockAccess, NO_ACCESS } = require('../lib/mockAccess');
const trial = require('../lib/trial');
const router = wrapRouter(express.Router());

// ---- Student: submit a completed attempt (called by TestRunner after postMessage from iframe) ----
// POST /api/attempts
// body: { test_id, test_type, score_raw, score_total, band_estimate, detail, started_at, mock_id }
router.post('/', requireAuth, async (req, res) => {
  const { test_id, test_type, score_raw, score_total, band_estimate, detail, started_at, mock_id } = req.body || {};
  if (!test_type) return res.status(400).json({ error: 'test_type required' });
  // Free trial: writing goes to a teacher for marking — that needs a real account.
  if (trial.isGuest(req.user) && /writing/.test(String(test_type))) {
    return res.status(403).json(trial.SIGNUP('Create a free account to send your writing to your teacher for marking. Your essay is kept on this page while you sign up.'));
  }

  // Mock sections are one-shot: once a student has any attempt recorded
  // against a test that belongs to a mock bundle, block a second submission
  // outright (not just hidden in the UI) so a student can't retake a section
  // via a direct link/replay and can't quietly improve on a graded score.
  // Checked by test_id (the test's own mock_id), not the mock_id sent in the
  // body, so this can't be bypassed by a request that omits it.
  if (test_id) {
    const { rows: testRows } = await query('SELECT mock_id FROM tests WHERE id = $1', [test_id]);
    const test = testRows[0];
    if (test && test.mock_id) {
      if (!(await hasMockAccess(req.user, test.mock_id))) return res.status(403).json(NO_ACCESS);
      const { rows: existing } = await query(
        'SELECT id FROM attempts WHERE user_id = $1 AND test_id = $2 LIMIT 1',
        [req.user.userId, test_id]
      );
      if (existing[0]) {
        return res.status(409).json({ error: 'You\u2019ve already submitted this mock section — it can only be taken once.' });
      }
    }
  }

  // Standalone practice (no mock_id): reading/listening are auto-scored and
  // released immediately, only writing waits for a teacher.
  // Full-mock attempts (mock_id set) ALWAYS wait for teacher approval before
  // any score is shown to the student — reading and listening included, not
  // just writing — so the whole mock is reviewed and released together via
  // the student's inbox instead of leaking an instant auto-score.
  const isMockAttempt = !!mock_id;
  const status = (isMockAttempt || test_type === 'writing') ? 'pending_review' : 'completed';
  const bandFinal = status === 'pending_review' ? null : band_estimate;

  const { rows } = await query(
    `INSERT INTO attempts
      (user_id, test_id, test_type, mock_id, score_raw, score_total, band_estimate, band_final, detail_json, status, started_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [
      req.user.userId, test_id || null, test_type, mock_id || null,
      score_raw ?? null, score_total ?? null, band_estimate ?? null, bandFinal,
      detail ? JSON.stringify(detail) : null, status, started_at || null
    ]
  );

  res.status(201).json({ id: rows[0].id, status });
});

// ---- Admin: enter a speaking score manually (no test file for speaking) ----
// POST /api/attempts/speaking  { student_id, band_final, mock_id }
router.post('/speaking', requireAuth, requireRole('admin'), async (req, res) => {
  const { student_id, band_final, mock_id } = req.body || {};
  if (!student_id || band_final == null) return res.status(400).json({ error: 'student_id and band_final required' });
  const { rows } = await query(
    `INSERT INTO attempts (user_id, test_id, test_type, mock_id, band_estimate, band_final, status)
     VALUES ($1, NULL, 'speaking', $2, $3, $4, 'reviewed') RETURNING id`,
    [student_id, mock_id || null, band_final, band_final]
  );
  res.status(201).json({ id: rows[0].id });
});

// GET /api/attempts/mine?type=reading — the logged-in student's own attempts
// Left-joined with tests so the client can tell a full-test attempt apart
// from a single-passage (reading) / single-part (listening) practice attempt
// — e.g. to exclude those from the Analytics score-history line graph, which
// should only ever plot full tests. attempt.part_scope is null for attempts
// with no test row (writing/speaking, or a deleted test), which is treated
// as "full" (not a partial section) by the client.
router.get('/mine', requireAuth, async (req, res) => {
  const { type } = req.query;
  const { rows } = type
    ? await query(
        `SELECT a.*, t.part_scope, t.part_number
         FROM attempts a LEFT JOIN tests t ON t.id = a.test_id
         WHERE a.user_id = $1 AND a.test_type = $2 ORDER BY a.finished_at ASC`,
        [req.user.userId, type])
    : await query(
        `SELECT a.*, t.part_scope, t.part_number
         FROM attempts a LEFT JOIN tests t ON t.id = a.test_id
         WHERE a.user_id = $1 AND a.test_type <> 'course_writing' ORDER BY a.finished_at ASC`,
        [req.user.userId]);
  // A Full Mock section stays secret until the teacher has reviewed it: the
  // student's own list never carries its score, band or marked answers.
  res.json(rows.map(a => (a.mock_id && a.status === 'pending_review')
    ? { ...a, score_raw: null, band_estimate: null, band_final: null, detail_json: null }
    : a));
});

// Question kinds for one test, from its HTML (cached in test_qtypes). null if the file is gone.
async function kindsForTest(testId) {
  const { rows } = await query('SELECT version, kinds FROM test_qtypes WHERE test_id = $1', [testId]);
  if (rows[0] && rows[0].version === QT.CLASSIFIER_VERSION) return rows[0].kinds;
  const { rows: t } = await query('SELECT file_path FROM tests WHERE id = $1', [testId]);
  if (!t[0]?.file_path) return null;
  try {
    const { buffer } = await downloadTestFile(t[0].file_path);
    const kinds = QT.classifyTestHtml(buffer.toString('utf8'));
    await query(
      `INSERT INTO test_qtypes (test_id, version, kinds) VALUES ($1, $2, $3)
       ON CONFLICT (test_id) DO UPDATE SET version = EXCLUDED.version, kinds = EXCLUDED.kinds, classified_at = now()`,
      [testId, QT.CLASSIFIER_VERSION, JSON.stringify(kinds)]
    );
    return kinds;
  } catch (err) {
    return null;
  }
}

// GET /api/attempts/weak-areas?type=reading — the student's success rate for
// every IELTS question type (Analytics → "Success rate by question type").
// Types are worked out from each test file's own structure (no tagging), so
// all past attempts are re-read with the current rules. Questions the rules
// can't place fall back to the tag saved with the attempt. Pending-review
// attempts are left out, as everywhere a raw score could leak early.
router.get('/weak-areas', requireAuth, async (req, res) => {
  const { type } = req.query;
  if (!type || !['reading', 'listening'].includes(type)) {
    return res.status(400).json({ error: 'type must be reading or listening' });
  }
  await ensureFeatureSchema();
  const { rows } = await query(
    `SELECT a.id, a.test_id, a.finished_at, a.detail_json FROM attempts a
     LEFT JOIN tests t ON t.id = a.test_id
     WHERE a.user_id = $1 AND a.test_type = $2 AND a.status <> 'pending_review' AND a.detail_json IS NOT NULL
       AND COALESCE(t.part_scope, 'full') <> 'part'
     ORDER BY a.finished_at ASC`,
    [req.user.userId, type]
  );

  // Classify each distinct test once (a few at a time).
  const testIds = [...new Set(rows.map(r => r.test_id).filter(Boolean))];
  const kindsByTest = {};
  for (let i = 0; i < testIds.length; i += 4) {
    const chunk = testIds.slice(i, i + 4);
    const res4 = await Promise.all(chunk.map(id => kindsForTest(id)));
    chunk.forEach((id, k) => { kindsByTest[id] = res4[k]; });
  }

  const stats = {}; // label -> { correct, total, attempts:Set, recent:[bool] }
  for (const row of rows) {
    const breakdown = row.detail_json?.breakdown;
    if (!Array.isArray(breakdown)) continue;
    const kinds = kindsByTest[row.test_id] || {};
    for (const q of breakdown) {
      const kind = kinds[q.q] || kinds[String(q.q)] || QT.legacyKind(q) || 'other';
      const label = QT.labelFor(kind, type, QT.partOf(q, type));
      if (!stats[label]) stats[label] = { correct: 0, total: 0, attempts: new Set(), last: [] };
      const st = stats[label];
      st.total++;
      if (q.correct) st.correct++;
      st.attempts.add(row.id);
      st.last.push(!!q.correct);
    }
  }

  const all = type === 'reading' ? QT.READING_TYPES : QT.LISTENING_TYPES;
  const core = type === 'reading' ? QT.READING_TYPES : QT.LISTENING_CORE;
  const labels = [...core, ...all.filter(l => !core.includes(l) && stats[l]), ...(stats.Other ? ['Other'] : [])];
  const result = labels.map(label => {
    const st = stats[label];
    if (!st) return { qtype: label, correct: 0, total: 0, rate: null, tests: 0, recent_rate: null };
    const recent = st.last.slice(-10);
    return {
      qtype: label, correct: st.correct, total: st.total, rate: st.correct / st.total, tests: st.attempts.size,
      // Last 10 questions of this type — shows whether it's improving.
      recent_rate: recent.length >= 5 ? recent.filter(Boolean).length / recent.length : null
    };
  });
  res.json(result);
});

// POST /api/attempts/backfill-qtypes — admin-only, one-time (or repeatable)
// migration for attempts submitted before automatic question-type detection
// existed. Those attempts' detail_json.breakdown rows have no `qtype` field
// at all, so the weak-areas endpoint lumps every one of their questions into
// "Other". This re-downloads each affected test's HTML (grouped by test_id
// so a file is only fetched/parsed once no matter how many students took
// it), re-runs the same classifier the browser uses live, and patches the
// qtype back onto every historical breakdown row it can. Attempts whose
// test has since been deleted (test_id null, or its file missing from
// storage) are left alone — there's no source file left to classify from.
router.post('/backfill-qtypes', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows: attempts } = await query(
    `SELECT id, test_id, test_type, detail_json FROM attempts
     WHERE test_type IN ('reading','listening') AND detail_json IS NOT NULL AND test_id IS NOT NULL`
  );

  // Only attempts with at least one breakdown row missing qtype need work.
  const pending = attempts.filter(a => {
    const breakdown = a.detail_json?.breakdown;
    return Array.isArray(breakdown) && breakdown.some(q => q.qtype == null);
  });

  const byTest = {};
  pending.forEach(a => { (byTest[a.test_id] = byTest[a.test_id] || []).push(a); });

  let updated = 0;
  const failedTests = [];

  for (const testId of Object.keys(byTest)) {
    const { rows: testRows } = await query('SELECT file_path, type FROM tests WHERE id = $1', [testId]);
    const test = testRows[0];
    if (!test || !test.file_path) { failedTests.push(testId); continue; }

    let qTypeMap;
    try {
      const { buffer } = await downloadTestFile(test.file_path);
      qTypeMap = classifyTestHtml(buffer.toString('utf8'), test.type);
    } catch (err) {
      failedTests.push(testId);
      continue;
    }

    for (const a of byTest[testId]) {
      const detail = a.detail_json;
      detail.breakdown = detail.breakdown.map(q => ({ ...q, qtype: q.qtype || qTypeMap[q.q] || 'Other' }));
      await query('UPDATE attempts SET detail_json = $1 WHERE id = $2', [JSON.stringify(detail), a.id]);
      updated++;
    }
  }

  res.json({
    attemptsScanned: attempts.length,
    attemptsUpdated: updated,
    testsSkipped: failedTests
  });
});

// GET /api/attempts/latest — most recent attempt per section, for the dashboard "latest results" widget
router.get('/latest', requireAuth, async (req, res) => {
  const sections = ['reading', 'listening', 'writing', 'speaking'];
  const results = await Promise.all(sections.map(s =>
    query(
      'SELECT * FROM attempts WHERE user_id = $1 AND test_type = $2 ORDER BY finished_at DESC LIMIT 1',
      [req.user.userId, s]
    )
  ));
  const result = {};
  sections.forEach((s, i) => { result[s] = results[i].rows[0] || null; });
  res.json(result);
});

// GET /api/attempts/progress — completion % for the dashboard pie chart
router.get('/progress', requireAuth, async (req, res) => {
  const types = ['reading', 'listening', 'writing'];
  const [totals, done] = await Promise.all([
    Promise.all(types.map(type => query('SELECT COUNT(*) c FROM tests WHERE type = $1', [type]))),
    Promise.all(types.map(type => query(
      'SELECT COUNT(DISTINCT test_id) c FROM attempts WHERE user_id = $1 AND test_type = $2',
      [req.user.userId, type]
    )))
  ]);
  const totalByType = {};
  const doneByType = {};
  types.forEach((type, i) => {
    totalByType[type] = Number(totals[i].rows[0].c);
    doneByType[type] = Number(done[i].rows[0].c);
  });
  const totalAll = Object.values(totalByType).reduce((a, b) => a + b, 0);
  const doneAll = Object.values(doneByType).reduce((a, b) => a + b, 0);
  res.json({
    overallPercent: totalAll ? Math.round((doneAll / totalAll) * 100) : 0,
    byType: Object.fromEntries(
      types.map(t => [
        t,
        { done: doneByType[t], total: totalByType[t], percent: totalByType[t] ? Math.round((doneByType[t] / totalByType[t]) * 100) : 0 }
      ])
    )
  });
});

// GET /api/attempts/leaderboard — top students for Reading and Listening
// (auto-scored sections only), ranked by their best raw correct-answer count
// (score_raw/score_total), one entry per student (their best attempt only).
// Shown on the student dashboard.
// Registered before GET /:id so "leaderboard" is never swallowed as an id.
router.get('/leaderboard', requireAuth, async (req, res) => {
  const skills = ['reading', 'listening'];
  const results = await Promise.all(skills.map(skill => query(
    `SELECT * FROM (
       SELECT DISTINCT ON (a.user_id)
         a.user_id, u.name, a.score_raw, a.score_total, a.finished_at
       FROM attempts a JOIN users u ON u.id = a.user_id LEFT JOIN tests t ON t.id = a.test_id
       WHERE a.test_type = $1 AND a.status <> 'pending_review' AND a.score_raw IS NOT NULL AND u.role <> 'guest'
         AND COALESCE(t.part_scope, 'full') <> 'part'
       ORDER BY a.user_id, a.score_raw DESC, a.finished_at DESC
     ) best
     ORDER BY score_raw DESC, finished_at ASC
     LIMIT 5`,
    [skill]
  )));
  const out = {};
  skills.forEach((s, i) => {
    out[s] = results[i].rows.map(row => ({ name: row.name, score_raw: row.score_raw, score_total: row.score_total }));
  });
  res.json(out);
});

// ---- Admin: every result, across every student, as soon as it's submitted ----

// GET /api/attempts — admin-only feed of all attempts (newest first), with
// the student's name and the test's title joined in so the panel doesn't
// need a second round trip per row.
router.get('/', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query(`
    SELECT a.*, u.name as student_name, u.username as student_username, t.title as test_title
    FROM attempts a
    JOIN users u ON u.id = a.user_id
    LEFT JOIN tests t ON t.id = a.test_id
    WHERE a.test_type <> 'course_writing' AND u.role <> 'guest'
    ORDER BY a.finished_at DESC
  `);
  res.json(rows);
});

// GET /api/attempts/:id — single attempt detail (for the Analyze view)
router.get('/:id', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM attempts WHERE id = $1', [req.params.id]);
  const attempt = rows[0];
  if (!attempt) return res.status(404).json({ error: 'Not found' });
  if (!['admin', 'assistant'].includes(req.user.role) && attempt.user_id !== req.user.userId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  // A still-pending attempt must stay hidden from the student until a
  // teacher has actually reviewed it — this applies to every mock section
  // (reading, listening, and writing all wait together) so nothing leaks
  // before the whole mock is graded and released via the inbox. Once a
  // teacher approves it (status moves to 'reviewed'), the student can see
  // this attempt's full detail — including its answer-vs-correct-answer
  // breakdown — automatically, with no separate release step.
  if (!['admin', 'assistant'].includes(req.user.role) && attempt.status === 'pending_review') {
    return res.status(403).json({ error: 'pending_review', message: 'This result is awaiting your teacher\u2019s review.' });
  }
  res.json(attempt);
});

// ---- Admin: writing review queue ----

// GET /api/attempts/queue/pending — all writing attempts awaiting a human band score
router.get('/queue/pending', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query(`
    SELECT a.*, u.name as student_name, u.username as student_username, t.title as test_title
    FROM attempts a
    JOIN users u ON u.id = a.user_id
    LEFT JOIN tests t ON t.id = a.test_id
    WHERE a.status = 'pending_review' AND a.test_type <> 'course_writing' AND u.role <> 'guest'
    ORDER BY a.finished_at ASC
  `);
  // Re-derive the auto-estimate from the raw score with the current chart, so
  // attempts submitted before a table fix still show the right suggestion.
  for (const a of rows) {
    if ((a.test_type === 'reading' || a.test_type === 'listening') && a.score_raw != null && a.score_total) {
      const scaled = Math.round((Number(a.score_raw) / Number(a.score_total)) * 40);
      a.band_estimate = rawToBand(scaled, a.test_type === 'listening' ? 'listening' : 'academic');
    }
  }
  res.json(rows);
});

// PUT /api/attempts/:id/grade  { band_final, feedback }
router.put('/:id/grade', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { band_final, feedback } = req.body || {};
  const { rows } = await query('SELECT * FROM attempts WHERE id = $1', [req.params.id]);
  const attempt = rows[0];
  if (!attempt) return res.status(404).json({ error: 'Not found' });
  if (band_final == null) return res.status(400).json({ error: 'band_final required' });

  await query("UPDATE attempts SET band_final = $1, status = 'reviewed' WHERE id = $2", [band_final, req.params.id]);

  const sectionLabel = attempt.test_type ? attempt.test_type[0].toUpperCase() + attempt.test_type.slice(1) : 'Test';
  await query(
    `INSERT INTO messages (from_user_id, to_user_id, body, attempt_id) VALUES ($1, $2, $3, $4)`,
    [req.user.userId, attempt.user_id, feedback || `Your ${sectionLabel} result is ready: Band ${band_final}.`, attempt.id]
  );

  res.json({ ok: true });
});

// DELETE /api/attempts/:id — admin resets a student's attempt so they can
// retake that section. Mock sections are otherwise one-shot (see the
// duplicate-submission guard in POST /), keyed off whether ANY attempt row
// exists for that user+test_id — so removing the row is what actually lifts
// the lock; the student sees the section as "not attempted" again the next
// time they open Mock Center. Standalone practice attempts can be reset the
// same way too, though those already allow unlimited retakes on their own.
// Deleting a result removes it everywhere the student sees it (dashboard,
// analytics, mock results, result sheets) — and the inbox note that was sent
// when it was graded, so no orphaned "Your result is ready" message is left.
async function deleteAttempts(ids) {
  await query('DELETE FROM messages WHERE attempt_id = ANY($1::int[])', [ids]);
  const { rows } = await query('DELETE FROM attempts WHERE id = ANY($1::int[]) RETURNING id', [ids]);
  return rows.length;
}

// POST /api/attempts/bulk-delete  { ids: [..] }
router.post('/bulk-delete', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(n => parseInt(n, 10)).filter(Number.isInteger))];
  if (!ids.length) return res.status(400).json({ error: 'No results selected' });
  if (ids.length > 500) return res.status(400).json({ error: 'Select at most 500 at a time' });
  res.json({ deleted: await deleteAttempts(ids) });
});

router.delete('/:id', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || !(await deleteAttempts([id]))) return res.status(404).json({ error: 'Not found' });
  res.status(204).send();
});

module.exports = router;
