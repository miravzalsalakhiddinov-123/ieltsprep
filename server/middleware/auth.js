// middleware/auth.js — JWT-in-httpOnly-cookie auth, replacing express-session.
//
// Why: express-session (with the old SQLite-backed store) relied on the server
// process staying alive and holding session state. Vercel serverless functions
// are stateless and short-lived, so instead the login token itself carries the
// user's identity (signed with JWT_SECRET) and is verified on every request.

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { query } = require('../db/db');

// JWT_SECRET must be set in production. The old code fell back to a constant
// that is public in the source, which would let anyone forge an admin token.
// If it is missing we derive a private secret from other server-only secrets
// (so the site keeps working) and log loudly. Set JWT_SECRET to silence this.
function resolveSecret() {
  if (process.env.JWT_SECRET) {
    if (process.env.JWT_SECRET.length < 16) console.warn('[auth] JWT_SECRET is short — use 32+ random characters.');
    return process.env.JWT_SECRET;
  }
  const material = [process.env.DATABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.SUPABASE_SERVICE_KEY,
    process.env.GOOGLE_CLIENT_SECRET].filter(Boolean).join('|');
  if (material) {
    console.error('[auth] JWT_SECRET is missing — using a secret derived from server env. Set JWT_SECRET (32+ random chars).');
    return crypto.createHash('sha256').update('ielts-jwt|' + material).digest('hex');
  }
  if (process.env.NODE_ENV === 'production') {
    console.error('[auth] JWT_SECRET is not set and no server secret to derive one from — using a random per-instance secret.');
    return crypto.randomBytes(32).toString('hex');
  }
  return 'dev-only-secret-not-for-production';
}
const JWT_SECRET = resolveSecret();
const COOKIE_NAME = 'ielts_token';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, matches old session cookie

function signToken(user) {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: '30d' });
}

// NOTE on cookie settings: the recommended deploy (DEPLOY.md, single Vercel
// project) serves client and API from the same domain, so this cookie is
// same-site and 'lax' is enough. But if client and server ever end up on
// different domains (a split client/server deploy, or a client pointed at
// the wrong API URL), a 'lax' cookie set from a cross-site fetch() response
// is never sent back on the next request — login silently "doesn't stick".
// 'none' (with 'secure', required alongside it) works in both setups, so we
// use that in production rather than assuming same-site.
function cookieOptions() {
  const isProd = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
  };
}

function setAuthCookie(res, user) {
  const token = signToken(user);
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: MAX_AGE_MS });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

// The token proves who the user is, but the role is re-read from the database
// (cached ~30 s per server instance) so a deleted or demoted account loses
// access right away instead of keeping it until the 30-day token expires.
const USER_CACHE_MS = 30 * 1000;
const userCache = new Map(); // userId -> { role, at }

async function currentRole(userId) {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < USER_CACHE_MS) return hit.role;
  const { rows } = await query('SELECT role FROM users WHERE id = $1', [userId]);
  const role = rows[0] ? rows[0].role : null;
  userCache.set(userId, { role, at: Date.now() });
  if (userCache.size > 5000) userCache.delete(userCache.keys().next().value);
  return role;
}

// Call after deleting a user or changing their role.
function forgetUser(userId) { userCache.delete(Number(userId)); }

async function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not logged in' });
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Not logged in' });
  }
  let role;
  try {
    role = await currentRole(payload.userId);
  } catch (err) {
    return next(err); // DB down: a real error, not a silent pass
  }
  if (!role) {
    clearAuthCookie(res);
    return res.status(401).json({ error: 'Not logged in' });
  }
  req.user = { userId: payload.userId, role };
  next();
}

// requireRole('admin') — only the owner admin.
// requireRole('admin', 'assistant') — staff: the admin or an assistant account.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}

// The signed-in user if there is one (no error when there isn't).
function readUser(req) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return null;
  try { const p = jwt.verify(token, JWT_SECRET); return { userId: p.userId, role: p.role }; } catch { return null; }
}

module.exports = { requireAuth, requireRole, forgetUser, setAuthCookie, clearAuthCookie, readUser, COOKIE_NAME };
