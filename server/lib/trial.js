// lib/trial.js — the free trial for first-time visitors.
//
// A visitor gets a lightweight guest account (role 'guest') with one click —
// or automatically on their first visit — and can try a few items of every
// part of the site. Each item they open is recorded once; reopening it is
// always fine, a new one beyond the limit isn't. Signing up converts the
// guest account itself, so everything they did is kept.
const { query } = require('../db/db');
const { ensureFeatureSchema } = require('./featureSchema');

const DEFAULT = {
  enabled: true,
  limits: {
    reading: 2, listening: 2, writing: 1, trainer: 2, dictation: 1, memory: 1,
    vocab_set: 1, vocab_book_words: 10, speaking_sim: 1, samples: 3, course_lessons: 2
  }
};
const AREA = {
  reading: { label: 'Reading tests', unit: 'Reading test' },
  listening: { label: 'Listening tests', unit: 'Listening test' },
  writing: { label: 'Writing tasks', unit: 'Writing task' },
  trainer: { label: 'Trainer tasks', unit: 'Trainer task' },
  dictation: { label: 'Dictations', unit: 'dictation' },
  memory: { label: 'Memory reading texts', unit: 'memory reading text' },
  vocab_set: { label: 'Vocabulary sets', unit: 'vocabulary set' },
  vocab_book_words: { label: 'words of the vocabulary book', unit: 'word' },
  speaking_sim: { label: 'Speaking simulations', unit: 'Speaking simulation' },
  samples: { label: 'sample answers', unit: 'sample answer' },
  course_lessons: { label: 'free lessons per course', unit: 'lesson' }
};

let cache = null, cacheAt = 0;
async function settings() {
  if (cache && Date.now() - cacheAt < 30000) return cache;
  await ensureFeatureSchema();
  const { rows } = await query("SELECT value FROM app_settings WHERE key = 'trial'");
  const v = rows[0]?.value || {};
  cache = { enabled: v.enabled !== false, limits: { ...DEFAULT.limits, ...(v.limits || {}) } };
  cacheAt = Date.now();
  return cache;
}
function resetCache() { cache = null; }

const isGuest = user => user && user.role === 'guest';

function limitError(area, limit) {
  const a = AREA[area] || { label: 'this', unit: 'item' };
  return {
    code: 'trial_limit', area, limit,
    error: limit > 0
      ? `You’ve used your free ${limit === 1 ? a.unit : `${limit} ${a.label}`}. Create a free account to unlock everything — what you’ve done so far is kept.`
      : `${a.label[0].toUpperCase()}${a.label.slice(1)} are for registered students. Create a free account to unlock them.`
  };
}
const SIGNUP = message => ({ code: 'signup_required', error: message || 'Create a free account to do this — it takes a minute and your progress is kept.' });

// May this guest open item `ref` of `area`? Non-guests: always.
// Records the item on first use; returns { ok, used, limit }.
async function use(user, area, ref) {
  if (!isGuest(user)) return { ok: true };
  const s = await settings();
  const limit = s.limits[area] ?? 0;
  ref = String(ref);
  const { rows: had } = await query('SELECT 1 FROM trial_usage WHERE user_id = $1 AND area = $2 AND ref = $3', [user.userId, area, ref]);
  if (had[0]) return { ok: true };
  const { rows: cnt } = await query('SELECT COUNT(*)::int AS n FROM trial_usage WHERE user_id = $1 AND area = $2', [user.userId, area]);
  if (cnt[0].n >= limit) return { ok: false, used: cnt[0].n, limit };
  await query('INSERT INTO trial_usage (user_id, area, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [user.userId, area, ref]);
  return { ok: true, used: cnt[0].n + 1, limit };
}

// Express helper: returns true when allowed, otherwise answers 403 itself.
async function gate(req, res, area, ref) {
  const r = await use(req.user, area, ref);
  if (r.ok) return true;
  res.status(403).json(limitError(area, r.limit));
  return false;
}

// Middleware for things a guest can't do at all (teacher review, booking…).
function noGuest(message) {
  return (req, res, next) => {
    if (isGuest(req.user)) return res.status(403).json(SIGNUP(message));
    next();
  };
}

async function status(userId) {
  const s = await settings();
  const { rows } = await query('SELECT area, ref FROM trial_usage WHERE user_id = $1 ORDER BY created_at', [userId]);
  const used = {};
  rows.forEach(r => { (used[r.area] = used[r.area] || []).push(r.ref); });
  return { enabled: s.enabled, limits: s.limits, used };
}

module.exports = { DEFAULT, AREA, settings, resetCache, isGuest, use, gate, noGuest, limitError, SIGNUP, status };
