// middleware/security.js — origin allowlist (CORS + CSRF guard) and security headers.
//
// The auth cookie is SameSite=None in production, so a browser sends it on
// requests started by ANY website. Two things keep other sites out:
//   1. CORS only answers with Access-Control-Allow-Origin for trusted origins,
//      so another site cannot read our API responses.
//   2. originGuard refuses state-changing requests (POST/PUT/PATCH/DELETE)
//      whose Origin (or Referer) is not trusted, so another site cannot make a
//      signed-in student's browser change data (CSRF).
// Requests with neither header (curl, server-to-server, old webhooks) are let
// through: browsers always send Origin on cross-site POSTs.

const { getAppUrl } = require('../lib/appUrl');

const isProd = process.env.NODE_ENV === 'production';

function hostOf(url) {
  try { return new URL(url).host.toLowerCase(); } catch { return null; }
}

function trustedHosts() {
  const hosts = new Set(['ieltsready.uz', 'www.ieltsready.uz']);
  const add = u => { const h = hostOf(u); if (h) hosts.add(h); };
  (process.env.CLIENT_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean).forEach(add);
  add(getAppUrl());
  if (process.env.VERCEL_URL) hosts.add(process.env.VERCEL_URL.toLowerCase());
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) hosts.add(process.env.VERCEL_PROJECT_PRODUCTION_URL.toLowerCase());
  if (process.env.VERCEL_BRANCH_URL) hosts.add(process.env.VERCEL_BRANCH_URL.toLowerCase());
  return hosts;
}
const TRUSTED = trustedHosts();

function requestHost(req) {
  return String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
}

function isTrustedOrigin(origin, req) {
  const h = hostOf(origin);
  if (!h) return false;
  if (TRUSTED.has(h)) return true;
  if (req && h === requestHost(req)) return true; // same-origin (any deploy domain)
  if (!isProd && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h)) return true;
  return false;
}

// For the `cors` package: origin callback that sees the request.
function corsOptionsDelegate(req, cb) {
  const origin = req.get('origin');
  const allowed = !origin || isTrustedOrigin(origin, req);
  cb(null, { origin: allowed ? (origin || true) : false, credentials: true });
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
function originGuard(req, res, next) {
  if (SAFE.has(req.method)) return next();
  const origin = req.get('origin');
  const referer = req.get('referer');
  const src = origin && origin !== 'null' ? origin : referer;
  if (!src) {
    // "Origin: null" comes from sandboxed iframes / file:// pages — never ours.
    if (origin === 'null') return res.status(403).json({ error: 'Request blocked (untrusted origin).' });
    return next();
  }
  if (isTrustedOrigin(src, req)) return next();
  console.warn('[security] blocked', req.method, req.originalUrl, 'from', src);
  return res.status(403).json({ error: 'Request blocked (untrusted origin).' });
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (isProd) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
}

module.exports = { corsOptionsDelegate, originGuard, securityHeaders, isTrustedOrigin };
