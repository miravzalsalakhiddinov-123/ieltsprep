// routes/trial.js — free-trial status for guests, settings + funnel for the owner.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const trial = require('../lib/trial');
const VB = require('../lib/vocabBook');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

// What the whole site has — used in "sign up to unlock all 78 Reading tests".
let totalsCache = null, totalsAt = 0;
async function totals() {
  if (totalsCache && Date.now() - totalsAt < 5 * 60 * 1000) return totalsCache;
  const one = async (sql) => { try { const { rows } = await query(sql); return rows[0]?.n || 0; } catch { return 0; } };
  totalsCache = {
    reading: await one("SELECT COUNT(*)::int n FROM tests WHERE type = 'reading' AND mock_id IS NULL"),
    listening: await one("SELECT COUNT(*)::int n FROM tests WHERE type = 'listening' AND mock_id IS NULL"),
    writing: await one("SELECT COUNT(*)::int n FROM tests WHERE type = 'writing' AND mock_id IS NULL"),
    mocks: await one('SELECT COUNT(*)::int n FROM mocks'),
    courses: await one('SELECT COUNT(*)::int n FROM courses WHERE published'),
    trainer: await one('SELECT COUNT(*)::int n FROM trainer_tasks k JOIN trainer_types t ON t.id = k.type_id WHERE k.published AND t.published'),
    speaking_sim: await one('SELECT COUNT(*)::int n FROM speaking_sim_sets WHERE published'),
    vocab_words: VB.book().tests.reduce((a, t) => a + t.w.length, 0),
    vocab_tests: VB.book().tests.length
  };
  totalsAt = Date.now();
  return totalsCache;
}

router.get('/', requireAuth, async (req, res) => {
  if (!trial.isGuest(req.user)) return res.json({ guest: false });
  res.json({ guest: true, ...(await trial.status(req.user.userId)), totals: await totals() });
});

// ---------- owner ----------
const admin = wrapRouter(express.Router());
admin.use(requireAuth, requireRole('admin'));

admin.get('/', async (req, res) => {
  const s = await trial.settings();
  const { rows: f } = await query(`
    SELECT
      COUNT(*) FILTER (WHERE was_guest AND created_at > now() - interval '7 days' AND role = 'guest')::int AS guests_7,
      COUNT(*) FILTER (WHERE was_guest AND converted_at > now() - interval '7 days')::int AS converted_7,
      COUNT(*) FILTER (WHERE was_guest AND role = 'guest' AND created_at > now() - interval '30 days')::int AS guests_30,
      COUNT(*) FILTER (WHERE was_guest AND converted_at > now() - interval '30 days')::int AS converted_30,
      COUNT(*) FILTER (WHERE was_guest AND converted_at IS NOT NULL)::int AS converted_all,
      COUNT(*) FILTER (WHERE role = 'guest')::int AS guests_now
    FROM users`);
  const { rows: areas } = await query(`
    SELECT t.area, COUNT(DISTINCT t.user_id)::int AS people,
           COUNT(DISTINCT t.user_id) FILTER (WHERE u.converted_at IS NOT NULL)::int AS converted
    FROM trial_usage t JOIN users u ON u.id = t.user_id
    WHERE t.created_at > now() - interval '30 days'
    GROUP BY t.area ORDER BY people DESC`);
  const { rows: days } = await query(`
    SELECT d::date AS day,
      (SELECT COUNT(*)::int FROM users WHERE was_guest AND created_at::date = d::date AND role = 'guest') +
      (SELECT COUNT(*)::int FROM users WHERE was_guest AND converted_at::date = d::date) AS guests,
      (SELECT COUNT(*)::int FROM users WHERE was_guest AND converted_at::date = d::date) AS signups
    FROM generate_series((now() - interval '13 days')::date, now()::date, interval '1 day') d`);
  res.json({ settings: s, defaults: trial.DEFAULT, areas_meta: trial.AREA, funnel: f[0], areas, days });
});

admin.put('/', async (req, res) => {
  const b = req.body || {};
  const cur = await trial.settings();
  const limits = { ...cur.limits };
  Object.keys(trial.DEFAULT.limits).forEach(k => {
    if (b.limits && b.limits[k] !== undefined) limits[k] = Math.max(0, Math.min(k === 'vocab_book_words' ? 117 : 50, parseInt(b.limits[k], 10) || 0));
  });
  const value = { enabled: b.enabled === undefined ? cur.enabled : !!b.enabled, limits, first_tests: true };
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('trial', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(value)]);
  trial.resetCache();
  res.json(value);
});

router.use('/admin', admin);
module.exports = router;
