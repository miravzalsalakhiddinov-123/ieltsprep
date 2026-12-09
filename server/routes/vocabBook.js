// routes/vocabBook.js — "Vocabulary = Success" as a word-by-word workbook.
// The student picks Russian or Uzbek once (only an admin can change it),
// then picks any of the 225 tests. Inside a test only the words
// they've written an example for + the next word are ever sent to the
// browser, so later words can't be peeked at. Examples aren't marked.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const VB = require('../lib/vocabBook');
const trial = require('../lib/trial');
const { buildVocabPdf } = require('../lib/vocabPdf');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
router.use(requireAuth);

const LANGS = ['ru', 'uz'];
const LANG_LABEL = { ru: 'Russian translation', uz: 'Uzbek translation' };
const TOTAL_TESTS = () => VB.book().tests.length;
const MIN_WORDS = 3;

async function enrollment(userId) {
  const { rows } = await query('SELECT lang, started_at FROM vocab_book_enrollments WHERE user_id = $1', [userId]);
  return rows[0] || null;
}
async function doneSet(userId) {
  const { rows } = await query('SELECT test_n, completed_at FROM vocab_book_done WHERE user_id = $1', [userId]);
  return new Map(rows.map(r => [r.test_n, r.completed_at]));
}
// Every test is open — the student picks any. "Current" is the test they're
// in the middle of (else the first one not finished yet).
function currentTest(done, written) {
  const started = Object.keys(written || {}).map(Number).filter(n => !done.has(n)).sort((a, c) => a - c);
  if (started.length) return started[0];
  for (let n = 1; n <= TOTAL_TESTS(); n++) if (!done.has(n)) return n;
  return null;   // whole book finished
}

// What the student may see of one test right now.
async function testState(userId, n, lang, { full = false } = {}) {
  const all = VB.words(n, lang);
  const { rows } = await query('SELECT word_n, example, updated_at FROM vocab_book_examples WHERE user_id = $1 AND test_n = $2', [userId, n]);
  const ex = new Map(rows.map(r => [r.word_n, r.example]));
  let next = all.findIndex(w => !ex.has(w.n));            // first word without an example
  if (next < 0) next = all.length;
  const visible = full ? all : all.slice(0, Math.min(all.length, next + 1));
  return {
    n, total: all.length, written: ex.size, lang,
    words: visible.map(w => ({ ...w, example: ex.get(w.n) || null })),
    hidden: all.length - visible.length,
    finished: ex.size >= all.length
  };
}

function cleanExample(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 600); }
function exampleProblem(text) {
  if (!text) return 'Write an example sentence first.';
  if (text.split(' ').filter(Boolean).length < MIN_WORDS) return `Write a full example — at least ${MIN_WORDS} words.`;
  return null;
}

// ---------- student ----------
router.get('/', async (req, res) => {
  const b = VB.book();
  const en = await enrollment(req.user.userId);
  const base = { title: b.title, author: b.author, tests: b.tests.map(t => t.w.length), total_words: b.tests.reduce((a, t) => a + t.w.length, 0), langs: b.langs };
  if (!en) return res.json({ book: base, enrollment: null });
  const done = await doneSet(req.user.userId);
  const { rows } = await query('SELECT test_n, COUNT(*)::int AS n FROM vocab_book_examples WHERE user_id = $1 GROUP BY test_n', [req.user.userId]);
  const written = Object.fromEntries(rows.map(r => [r.test_n, r.n]));
  res.json({
    book: base,
    enrollment: { lang: en.lang, started_at: en.started_at },
    done: [...done.keys()].sort((a, c) => a - c),
    written,
    current: currentTest(done, written),
    examples: rows.reduce((a, r) => a + r.n, 0)
  });
});

router.post('/enroll', async (req, res) => {
  const lang = req.body?.lang;
  if (!LANGS.includes(lang)) return res.status(400).json({ error: 'Choose Russian or Uzbek.' });
  const en = await enrollment(req.user.userId);
  if (en) return res.status(409).json({ error: 'You have already started the book. Ask your teacher to change the language.' });
  await query('INSERT INTO vocab_book_enrollments (user_id, lang) VALUES ($1, $2)', [req.user.userId, lang]);
  res.status(201).json({ lang });
});

async function guard(req, res) {
  const n = parseInt(req.params.n, 10);
  if (!(n >= 1 && n <= TOTAL_TESTS())) { res.status(404).json({ error: 'Test not found' }); return null; }
  const en = await enrollment(req.user.userId);
  if (!en) { res.status(403).json({ error: 'Start the book first.' }); return null; }
  const done = await doneSet(req.user.userId);
  return { n, en, done };
}

router.get('/tests/:n(\\d+)', async (req, res) => {
  const g = await guard(req, res); if (!g) return;
  const st = await testState(req.user.userId, g.n, g.en.lang);
  res.json({ ...st, completed_at: g.done.get(g.n) || null, next_test: g.n < TOTAL_TESTS() ? g.n + 1 : null });
});

router.put('/tests/:n(\\d+)/words/:w(\\d+)', async (req, res) => {
  const g = await guard(req, res); if (!g) return;
  const w = parseInt(req.params.w, 10);
  const all = VB.words(g.n, g.en.lang);
  if (!(w >= 1 && w <= all.length)) return res.status(404).json({ error: 'Word not found' });
  const before = await testState(req.user.userId, g.n, g.en.lang);
  if (w > before.words.length) return res.status(403).json({ error: 'Write an example for the current word first.' });
  if (trial.isGuest(req.user) && !before.words.find(x => x.n === w && x.example)) {
    // guests: a few words in total, from any test(s) they like
    const lim = (await trial.settings()).limits.vocab_book_words;
    const { rows: c } = await query('SELECT COUNT(*)::int AS n FROM vocab_book_examples WHERE user_id = $1', [req.user.userId]);
    if (c[0].n >= lim) return res.status(403).json(trial.limitError('vocab_book_words', lim));
  }
  const text = cleanExample(req.body?.example);
  const problem = exampleProblem(text);
  if (problem) return res.status(400).json({ error: problem });
  await query(
    `INSERT INTO vocab_book_examples (user_id, test_n, word_n, example) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, test_n, word_n) DO UPDATE SET example = EXCLUDED.example, updated_at = now()`,
    [req.user.userId, g.n, w, text]);
  if (trial.isGuest(req.user)) query('INSERT INTO trial_usage (user_id, area, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [req.user.userId, 'vocab_book_words', `${g.n}:${w}`]).catch(() => {});
  const after = await testState(req.user.userId, g.n, g.en.lang);
  let completed_at = g.done.get(g.n) || null;
  if (after.finished && !completed_at) {
    const { rows } = await query(
      `INSERT INTO vocab_book_done (user_id, test_n) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING completed_at`, [req.user.userId, g.n]);
    completed_at = rows[0]?.completed_at || new Date();
  }
  res.json({ ...after, completed_at, next_test: g.n < TOTAL_TESTS() ? g.n + 1 : null });
});

// Flashcards for one test: only the words the student has already written an
// example for (their own sentence is on the back of the card).
router.get('/tests/:n(\\d+)/flashcards', async (req, res) => {
  const g = await guard(req, res); if (!g) return;
  const st = await testState(req.user.userId, g.n, g.en.lang);
  const cards = st.words.filter(w => w.example);
  res.json({ n: g.n, total: st.total, written: st.written, finished: st.finished, lang: g.en.lang, cards });
});

async function sendPdf(res, userId, n, lang, studentName, completedAt) {
  const st = await testState(userId, n, lang, { full: true });
  const buf = await buildVocabPdf({
    bookTitle: VB.book().title, testN: n, student: studentName, langLabel: LANG_LABEL[lang],
    rows: st.words, completedAt
  });
  const name = `Vocabulary Test ${n} - ${studentName}`.replace(/[\\/:*?"<>|]+/g, '');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`);
  res.send(buf);
}

router.get('/tests/:n(\\d+)/pdf', async (req, res) => {
  const g = await guard(req, res); if (!g) return;
  if (!g.done.has(g.n)) return res.status(403).json({ error: 'Finish the test to download it.' });
  const { rows } = await query('SELECT name FROM users WHERE id = $1', [req.user.userId]);
  await sendPdf(res, req.user.userId, g.n, g.en.lang, rows[0]?.name || 'Student', g.done.get(g.n));
});

// ---------- teachers ----------
const staff = requireRole('admin', 'assistant');

router.get('/admin/students', staff, async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.name, u.username, e.lang, e.started_at, e.updated_at AS lang_changed_at,
            (SELECT COUNT(*)::int FROM vocab_book_done d WHERE d.user_id = u.id) AS tests_done,
            (SELECT COUNT(*)::int FROM vocab_book_examples x WHERE x.user_id = u.id) AS examples,
            (SELECT MAX(x.updated_at) FROM vocab_book_examples x WHERE x.user_id = u.id) AS last_active
     FROM users u LEFT JOIN vocab_book_enrollments e ON e.user_id = u.id
     WHERE u.role = 'student'
     ORDER BY (e.user_id IS NULL), last_active DESC NULLS LAST, u.name`);
  res.json({ total_tests: TOTAL_TESTS(), students: rows });
});

// Set or change a student's language (also works before they've started).
router.put('/admin/students/:id(\\d+)', staff, async (req, res) => {
  const lang = req.body?.lang;
  const { rows: u } = await query(`SELECT id FROM users WHERE id = $1 AND role = 'student'`, [req.params.id]);
  if (!u[0]) return res.status(404).json({ error: 'Student not found' });
  if (lang === null || lang === '') {
    await query('DELETE FROM vocab_book_enrollments WHERE user_id = $1', [u[0].id]);
    return res.json({ lang: null });
  }
  if (!LANGS.includes(lang)) return res.status(400).json({ error: 'Choose Russian or Uzbek.' });
  await query(
    `INSERT INTO vocab_book_enrollments (user_id, lang, changed_by) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET lang = EXCLUDED.lang, changed_by = EXCLUDED.changed_by, updated_at = now()`,
    [u[0].id, lang, req.user.userId]);
  res.json({ lang });
});

router.get('/admin/students/:id(\\d+)', staff, async (req, res) => {
  const { rows: u } = await query(`SELECT id, name FROM users WHERE id = $1 AND role = 'student'`, [req.params.id]);
  if (!u[0]) return res.status(404).json({ error: 'Student not found' });
  const en = await enrollment(u[0].id);
  const done = await doneSet(u[0].id);
  const { rows } = await query('SELECT test_n, COUNT(*)::int AS n, MAX(updated_at) AS last FROM vocab_book_examples WHERE user_id = $1 GROUP BY test_n ORDER BY test_n', [u[0].id]);
  res.json({
    student: u[0], lang: en?.lang || null,
    tests: rows.map(r => ({ n: r.test_n, written: r.n, total: VB.test(r.test_n).w.length, completed_at: done.get(r.test_n) || null, last: r.last }))
  });
});

router.get('/admin/students/:id(\\d+)/tests/:n(\\d+)', staff, async (req, res) => {
  const n = parseInt(req.params.n, 10);
  if (!VB.test(n)) return res.status(404).json({ error: 'Test not found' });
  const en = await enrollment(req.params.id);
  const st = await testState(req.params.id, n, en?.lang || 'ru', { full: true });
  res.json({ ...st, words: st.words.filter(w => w.example) });
});

router.get('/admin/students/:id(\\d+)/tests/:n(\\d+)/pdf', staff, async (req, res) => {
  const n = parseInt(req.params.n, 10);
  if (!VB.test(n)) return res.status(404).json({ error: 'Test not found' });
  const { rows: u } = await query('SELECT id, name FROM users WHERE id = $1', [req.params.id]);
  if (!u[0]) return res.status(404).json({ error: 'Student not found' });
  const en = await enrollment(u[0].id);
  const done = await doneSet(u[0].id);
  await sendPdf(res, u[0].id, n, en?.lang || 'ru', u[0].name, done.get(n));
});

module.exports = router;
