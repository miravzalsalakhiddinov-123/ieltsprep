const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query } = require('../db/db');
const { requireAuth, requireRole, setAuthCookie, clearAuthCookie, readUser, forgetUser } = require('../middleware/auth');
const trial = require('../lib/trial');
const { ensureFeatureSchema } = require('../lib/featureSchema');
const wrapRouter = require('../lib/wrapRouter');
const { sendVerificationEmail } = require('../lib/mailer');
const { getAppUrl } = require('../lib/appUrl');

const router = wrapRouter(express.Router());

// Turns "jane.doe@gmail.com" into a unique username like "janedoe", adding a
// numeric suffix ("janedoe2") if that's already taken. Used only for accounts
// created via Google sign-in — username/password signups pick their own.
async function generateUsernameFromEmail(email) {
  const base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '') || 'student';
  let candidate = base;
  let suffix = 1;
  // Bounded loop — realistically resolves on the first or second try.
  while (suffix < 1000) {
    const { rows } = await query('SELECT id FROM users WHERE username = $1', [candidate]);
    if (!rows[0]) return candidate;
    suffix += 1;
    candidate = `${base}${suffix}`;
  }
  return `${base}${crypto.randomBytes(3).toString('hex')}`;
}

// POST /api/auth/register — public. Anyone can create their own student
// account. Deliberately does NOT log the user in (no setAuthCookie here) —
// they're sent back to the login page and have to sign in with the
// credentials they just created, same as the assistant described. The
// account starts unverified; a verification link is emailed and login is
// blocked until it's clicked (see /login and /verify below).
// ---- Free trial: guest accounts ----
// POST /api/auth/guest — a first-time visitor starts exploring without signing
// up. A light account is created so their tries, scores and examples are
// saved — and kept when they register (the guest account is converted).
const ipHash = req => crypto.createHash('sha256').update(String((req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim()) + '|ielts').digest('hex').slice(0, 24);

// ---- Brute-force protection (login / register / resend) ----
// Failed attempts are counted per network (hashed IP) and per username over
// 15 minutes. Stored in the DB so it works across serverless instances.
const THROTTLE = { ip: 30, user: 10, windowMin: 15 };
async function tooManyAttempts(action, ip, username) {
  await ensureFeatureSchema();
  const { rows } = await query(
    `SELECT COUNT(*) FILTER (WHERE key = $2)::int AS by_ip, COUNT(*) FILTER (WHERE key = $3)::int AS by_user
       FROM auth_attempts WHERE action = $1 AND key IN ($2, $3) AND created_at > now() - ($4 || ' minutes')::interval`,
    [action, 'ip:' + ip, 'u:' + (username || ''), String(THROTTLE.windowMin)]);
  return rows[0].by_ip >= THROTTLE.ip || (username && rows[0].by_user >= THROTTLE.user);
}
async function noteAttempt(action, ip, username) {
  await query('INSERT INTO auth_attempts (action, key) VALUES ($1, $2)', [action, 'ip:' + ip]);
  if (username) await query('INSERT INTO auth_attempts (action, key) VALUES ($1, $2)', [action, 'u:' + username]);
  if (Math.random() < 0.02) query("DELETE FROM auth_attempts WHERE created_at < now() - interval '1 day'").catch(err => console.error('[auth_attempts cleanup]', err.message));
}
const TOO_MANY = 'Too many attempts. Please wait 15 minutes and try again.';
let lastCleanup = 0;
async function cleanupGuests() {
  if (Date.now() - lastCleanup < 6 * 3600 * 1000) return;
  lastCleanup = Date.now();
  // guests who never signed up, untouched for 30 days
  const { rows } = await query(
    `SELECT id FROM users WHERE role = 'guest' AND created_at < now() - interval '30 days' LIMIT 500`);
  const ids = rows.map(r => r.id);
  if (!ids.length) return;
  await query('DELETE FROM attempts WHERE user_id = ANY($1)', [ids]).catch(() => {});
  await query('DELETE FROM messages WHERE from_user_id = ANY($1) OR to_user_id = ANY($1)', [ids]).catch(() => {});
  for (const id of ids) { await query('DELETE FROM users WHERE id = $1', [id]).catch(err => console.error('[guest cleanup]', err.message)); forgetUser(id); }
}
router.post('/guest', async (req, res) => {
  await ensureFeatureSchema();
  const s = await trial.settings();
  if (!s.enabled) return res.status(403).json({ error: 'The free trial is closed — please sign up.' });
  const current = readUser(req);
  if (current && current.role !== 'guest') return res.status(400).json({ error: 'You are already signed in.' });
  if (current && current.role === 'guest') {
    const { rows } = await query("SELECT id, name, username, role FROM users WHERE id = $1 AND role = 'guest'", [current.userId]);
    if (rows[0]) return res.json(rows[0]);
  }
  const ip = ipHash(req);
  const { rows: recent } = await query(
    "SELECT COUNT(*)::int AS n FROM users WHERE role = 'guest' AND guest_ip = $1 AND created_at > now() - interval '1 hour'", [ip]);
  if (recent[0].n >= 30) return res.status(429).json({ error: 'Too many trial sessions from this network — please sign up or try again later.' });
  const username = 'guest_' + crypto.randomBytes(5).toString('hex');
  const { rows } = await query(
    `INSERT INTO users (name, username, role, is_verified, was_guest, guest_ip) VALUES ('Guest', $1, 'guest', true, true, $2)
     RETURNING id, name, username, role`, [username, ip]);
  setAuthCookie(res, rows[0]);
  cleanupGuests().catch(() => {});
  res.status(201).json(rows[0]);
});

router.post('/register', async (req, res) => {
  const { name, username, password, email } = req.body || {};
  const ip = ipHash(req);
  if (await tooManyAttempts('register', ip, null)) return res.status(429).json({ error: TOO_MANY });
  await noteAttempt('register', ip, null);
  if (!name || !name.trim() || !username || !username.trim() || !password || !email || !email.trim()) {
    return res.status(400).json({ error: 'Name, username, email and password are required' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }
  const cleanUsername = username.trim().toLowerCase();
  const existingUsername = await query('SELECT id FROM users WHERE username = $1', [cleanUsername]);
  if (existingUsername.rows[0]) return res.status(409).json({ error: 'That username is already taken' });

  const existingEmail = await query('SELECT id, is_verified FROM users WHERE email = $1', [cleanEmail]);
  if (existingEmail.rows[0]) {
    if (existingEmail.rows[0].is_verified) {
      return res.status(409).json({ error: 'An account with this email already exists. Try logging in instead.' });
    }
    // Unverified account already sitting there (e.g. from an earlier signup
    // where the verification email never arrived) — rather than blocking
    // the person with a confusing duplicate-key error, just resend the link.
    const token = crypto.randomBytes(32).toString('hex');
    await query('UPDATE users SET verification_token = $1, verification_sent_at = now() WHERE id = $2', [token, existingEmail.rows[0].id]);
    try { await sendVerificationEmail({ id: existingEmail.rows[0].id, name: name.trim(), email: cleanEmail }, token); } catch (err) { console.error('[register] resend to unverified existing account failed', err); }
    return res.status(409).json({ error: 'An account with this email already exists but is not verified yet. We just sent a new verification link — check your inbox.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const token = crypto.randomBytes(32).toString('hex');
  // Signing up from a free-trial session: turn that guest account into the
  // real one, so every test, example and lesson they tried stays theirs.
  const current = readUser(req);
  let rows;
  let converted = false;
  if (current && current.role === 'guest') {
    ({ rows } = await query(
      `UPDATE users SET name = $1, username = $2, password_hash = $3, role = 'student', email = $4, is_verified = false,
              verification_token = $5, verification_sent_at = now(), converted_at = now(), created_at = now()
       WHERE id = $6 AND role = 'guest' RETURNING id`,
      [name.trim(), cleanUsername, hash, cleanEmail, token, current.userId]));
    converted = !!rows[0];
  }
  if (!converted) {
    ({ rows } = await query(
      `INSERT INTO users (name, username, password_hash, role, email, is_verified, verification_token, verification_sent_at)
       VALUES ($1, $2, $3, $4, $5, false, $6, now()) RETURNING id`,
      [name.trim(), cleanUsername, hash, 'student', cleanEmail, token]
    ));
  } else {
    // they verify by email and then log in (unverified accounts can't stay signed in)
    clearAuthCookie(res);
  }
  const user = { id: rows[0].id, name: name.trim(), email: cleanEmail };
  try {
    await sendVerificationEmail(user, token);
  } catch (err) {
    console.error('[register] failed to send verification email', err);
  }
  res.status(201).json({ id: user.id, name: user.name, username: cleanUsername, role: 'student', converted });
});

// GET /api/auth/verify?token=... — public, called from the link in the
// verification email.
router.get('/verify', async (req, res) => {
  const { token } = req.query || {};
  if (!token) return res.status(400).json({ error: 'Missing token' });
  const { rows } = await query('SELECT id FROM users WHERE verification_token = $1', [token]);
  if (!rows[0]) return res.status(400).json({ error: 'This verification link is invalid or has already been used.' });
  await query('UPDATE users SET is_verified = true, verification_token = NULL WHERE id = $1', [rows[0].id]);
  res.json({ ok: true });
});

// POST /api/auth/resend-verification  { username }
router.post('/resend-verification', async (req, res) => {
  const { username } = req.body || {};
  if (!username) return res.status(400).json({ error: 'username required' });
  const ip = ipHash(req), uname = String(username).trim().toLowerCase();
  if (await tooManyAttempts('resend', ip, uname)) return res.status(429).json({ error: TOO_MANY });
  await noteAttempt('resend', ip, uname);
  const { rows } = await query('SELECT * FROM users WHERE username = $1', [uname]);
  const user = rows[0];
  if (!user || !user.email) return res.json({ ok: true }); // don't leak account existence
  if (user.is_verified) return res.json({ ok: true });
  const token = crypto.randomBytes(32).toString('hex');
  await query('UPDATE users SET verification_token = $1, verification_sent_at = now() WHERE id = $2', [token, user.id]);
  try { await sendVerificationEmail(user, token); } catch (err) { console.error('[resend-verification]', err); }
  res.json({ ok: true });
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  if (typeof username !== 'string' || typeof password !== 'string' || username.length > 200 || password.length > 200) {
    return res.status(400).json({ error: 'Invalid username or password' });
  }
  const ip = ipHash(req), uname = username.trim().toLowerCase();
  if (await tooManyAttempts('login', ip, uname)) return res.status(429).json({ error: TOO_MANY });

  const { rows } = await query('SELECT * FROM users WHERE username = $1', [username]);
  const user = rows[0];
  if (!user) { await noteAttempt('login', ip, uname); return res.status(401).json({ error: 'Invalid username or password' }); }

  if (!user.password_hash) {
    // Account was created via Google sign-in and never set a password.
    return res.status(401).json({ error: 'This account uses Google sign-in. Use the "Sign in with Google" button instead.', code: 'google_only' });
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) { await noteAttempt('login', ip, uname); return res.status(401).json({ error: 'Invalid username or password' }); }
  query("DELETE FROM auth_attempts WHERE action = 'login' AND key = $1", ['u:' + uname]).catch(err => console.error('[auth_attempts]', err.message));

  if (!user.is_verified) {
    return res.status(403).json({ error: 'Please verify your email before logging in.', code: 'unverified' });
  }

  setAuthCookie(res, user);
  res.json({ id: user.id, name: user.name, username: user.username, role: user.role });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT id, name, username, role FROM users WHERE id = $1', [req.user.userId]);
  const user = rows[0];
  if (!user) return res.status(401).json({ error: 'Not logged in' });
  res.json(user);
});

// GET /api/auth/me/account — profile details for the Account page.
router.get('/me/account', requireAuth, async (req, res) => {
  const { rows } = await query(
    'SELECT id, name, username, email, role, (password_hash IS NOT NULL) AS has_password, created_at FROM users WHERE id = $1',
    [req.user.userId]
  );
  if (!rows[0]) return res.status(401).json({ error: 'Not logged in' });
  res.json(rows[0]);
});

// PUT /api/auth/me/name  { name } — any logged-in user changes the name shown on the site.
router.put('/me/name', requireAuth, async (req, res) => {
  const name = String(req.body?.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
  if (name.length > 60) return res.status(400).json({ error: 'That name is too long — 60 characters at most.' });
  if (/[<>]/.test(name)) return res.status(400).json({ error: 'The name can’t contain < or >.' });
  const { rows } = await query('UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, username, role', [name, req.user.userId]);
  if (!rows[0]) return res.status(401).json({ error: 'Not logged in' });
  res.json(rows[0]);
});

// PUT /api/auth/me/password  { current_password, new_password }
// Any logged-in user changes their own password. Accounts created with Google
// sign-in have no password yet, so they can set one without a current password.
router.put('/me/password', requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  const { rows } = await query('SELECT id, password_hash FROM users WHERE id = $1', [req.user.userId]);
  const user = rows[0];
  if (!user) return res.status(401).json({ error: 'Not logged in' });
  if (!new_password || String(new_password).length < 6) {
    return res.status(400).json({ error: 'The new password must be at least 6 characters.' });
  }
  if (String(new_password).length > 200) return res.status(400).json({ error: 'That password is too long.' });
  if (user.password_hash) {
    if (!current_password || !bcrypt.compareSync(String(current_password), user.password_hash)) {
      return res.status(400).json({ error: 'Your current password is not correct.' });
    }
    if (bcrypt.compareSync(String(new_password), user.password_hash)) {
      return res.status(400).json({ error: 'The new password is the same as the current one.' });
    }
  }
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [bcrypt.hashSync(String(new_password), 10), user.id]);
  res.json({ ok: true });
});

// ---- Admin-only: manage student accounts ----

// GET /api/auth/students
router.get('/students', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query(
    "SELECT id, name, username, email, created_at FROM users WHERE role = 'student' ORDER BY name"
  );
  res.json(rows);
});

// "New students" for each teacher: everyone who joined since that teacher
// last opened the Students page (remembered per account, so it works on any
// device). The first time, the last 7 days count as new.
const seenKey = uid => `students_seen:${uid}`;
async function lastSeen(uid) {
  const { rows } = await query('SELECT value FROM app_settings WHERE key = $1', [seenKey(uid)]);
  const at = rows[0]?.value?.at;
  return at ? new Date(at) : new Date(Date.now() - 7 * 86400000);
}

// GET /api/auth/students/new-count → { count, since }
router.get('/students/new-count', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const since = await lastSeen(req.user.userId);
  const { rows } = await query("SELECT COUNT(*)::int AS n FROM users WHERE role = 'student' AND created_at > $1", [since]);
  res.json({ count: rows[0].n, since });
});

// POST /api/auth/students/seen → marks everyone as seen; returns the previous time
router.post('/students/seen', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const previous = await lastSeen(req.user.userId);
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [seenKey(req.user.userId), JSON.stringify({ at: new Date().toISOString() })]);
  res.json({ previous });
});

// POST /api/auth/students  { name, username, password }
router.post('/students', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { name, username, password } = req.body || {};
  if (!name || !username || !password) {
    return res.status(400).json({ error: 'name, username, password are required' });
  }
  const existing = await query('SELECT id FROM users WHERE username = $1', [username]);
  if (existing.rows[0]) return res.status(409).json({ error: 'Username already taken' });

  const hash = bcrypt.hashSync(password, 10);
  const { rows } = await query(
    'INSERT INTO users (name, username, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [name, username, hash, 'student']
  );

  res.status(201).json({ id: rows[0].id, name, username, role: 'student' });
});

// PUT /api/auth/students/:id/password  { password }
router.put('/students/:id/password', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'password is required' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const hash = bcrypt.hashSync(String(password), 10);
  await query("UPDATE users SET password_hash = $1 WHERE id = $2 AND role = 'student'", [hash, req.params.id]);
  res.json({ ok: true });
});

// DELETE /api/auth/students/:id
router.delete('/students/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { rows } = await query(
      "DELETE FROM users WHERE id = $1 AND role = 'student' RETURNING id",
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Student not found' });
    forgetUser(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Could not delete student: ' + err.message });
  }
});

// ---- Admin-only: manage assistant accounts ----
// An assistant can log in to the admin panel and use Students (list/add/reset
// password), Review Queue, Results and Messages. They cannot touch tests,
// lessons, vocabulary, mocks, blog, result sheets, delete students, or manage
// other staff accounts — those routes still require role 'admin'.
let roleConstraintReady = null;
function ensureAssistantRole() {
  if (!roleConstraintReady) {
    roleConstraintReady = (async () => {
      await query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
      // Must keep 'guest' (free trial) — dropping it broke guest sign-ups and
      // failed outright whenever guest rows existed.
      await query("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','assistant','student','guest'))");
    })().catch(err => { roleConstraintReady = null; throw err; });
  }
  return roleConstraintReady;
}

// GET /api/auth/assistants
router.get('/assistants', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query("SELECT id, name, username, created_at FROM users WHERE role = 'assistant' ORDER BY name");
  res.json(rows);
});

// POST /api/auth/assistants  { name, username, password }
router.post('/assistants', requireAuth, requireRole('admin'), async (req, res) => {
  const { name, username, password } = req.body || {};
  if (!name || !username || !password) return res.status(400).json({ error: 'name, username, password are required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Use a password of at least 8 characters for an assistant account.' });
  await ensureAssistantRole();
  const uname = String(username).trim().toLowerCase();
  const existing = await query('SELECT id FROM users WHERE username = $1', [uname]);
  if (existing.rows[0]) return res.status(409).json({ error: 'Username already taken' });
  const hash = bcrypt.hashSync(password, 10);
  const { rows } = await query(
    "INSERT INTO users (name, username, password_hash, role, is_verified) VALUES ($1, $2, $3, 'assistant', true) RETURNING id",
    [name.trim(), uname, hash]
  );
  res.status(201).json({ id: rows[0].id, name: name.trim(), username: uname, role: 'assistant' });
});

// PUT /api/auth/assistants/:id/password  { password }
router.put('/assistants/:id/password', requireAuth, requireRole('admin'), async (req, res) => {
  const { password } = req.body || {};
  if (!password || String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  await query("UPDATE users SET password_hash = $1 WHERE id = $2 AND role = 'assistant'", [bcrypt.hashSync(password, 10), req.params.id]);
  res.json({ ok: true });
});

// DELETE /api/auth/assistants/:id
router.delete('/assistants/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query("DELETE FROM users WHERE id = $1 AND role = 'assistant' RETURNING id", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Assistant not found' });
  forgetUser(req.params.id);
  res.json({ ok: true });
});

// ---- Google sign-in ----
//
// Setup: create an OAuth Client ID (Web application) in Google Cloud Console
// and set GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET as env vars. Authorized
// redirect URI must be exactly `${APP_URL}/api/auth/google/callback`.
// If these env vars aren't set, both routes below return a clear error
// instead of a confusing crash, so the rest of the app (password login)
// keeps working either way.

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;

function googleRedirectUri() {
  return `${getAppUrl()}/api/auth/google/callback`;
}

// GET /api/auth/google — the "Sign in with Google" button links straight
// here; this redirects the browser on to Google's consent screen.
router.get('/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(500).send('Google sign-in is not configured (missing GOOGLE_CLIENT_ID).');
  }
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account'
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

// GET /api/auth/google/callback — Google redirects back here with a one-time
// code. Exchange it for the user's Google profile, find-or-create the local
// account, log them in, and send them to the dashboard.
router.get('/google/callback', async (req, res) => {
  const { code, error } = req.query || {};
  const appUrl = getAppUrl();
  if (error) return res.redirect(`${appUrl}/login?error=google_${error}`);
  if (!code) return res.redirect(`${appUrl}/login?error=google_no_code`);
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return res.status(500).send('Google sign-in is not configured on the server.');
  }

  // Exchange the code for tokens.
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: googleRedirectUri(),
      grant_type: 'authorization_code'
    })
  });
  if (!tokenRes.ok) {
    console.error('[google auth] token exchange failed', tokenRes.status, await tokenRes.text().catch(() => ''));
    return res.redirect(`${appUrl}/login?error=google_token_exchange`);
  }
  const { access_token } = await tokenRes.json();

  // Fetch the profile.
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${access_token}` }
  });
  if (!profileRes.ok) {
    console.error('[google auth] userinfo failed', profileRes.status);
    return res.redirect(`${appUrl}/login?error=google_profile`);
  }
  const profile = await profileRes.json();
  const googleId = profile.sub;
  const email = (profile.email || '').trim().toLowerCase();
  const name = profile.name || email.split('@')[0] || 'Student';
  if (!googleId || !email) return res.redirect(`${appUrl}/login?error=google_incomplete_profile`);

  // Find an existing account by google_id, then by email (so someone who
  // already signed up with a password can link Google to the same account),
  // else create a brand-new student account.
  let { rows } = await query('SELECT * FROM users WHERE google_id = $1', [googleId]);
  let user = rows[0];

  if (!user) {
    const byEmail = await query('SELECT * FROM users WHERE email = $1', [email]);
    if (byEmail.rows[0]) {
      user = byEmail.rows[0];
      await query('UPDATE users SET google_id = $1, is_verified = true WHERE id = $2', [googleId, user.id]);
    }
  }

  if (!user) {
    const current = readUser(req);
    if (current && current.role === 'guest') {
      const username = await generateUsernameFromEmail(email);
      const { rows: conv } = await query(
        `UPDATE users SET name = $1, username = $2, role = 'student', email = $3, is_verified = true, google_id = $4, converted_at = now(), created_at = now()
         WHERE id = $5 AND role = 'guest' RETURNING *`, [name, username, email, googleId, current.userId]);
      user = conv[0] || null;
    }
  }

  if (!user) {
    const username = await generateUsernameFromEmail(email);
    const { rows: created } = await query(
      `INSERT INTO users (name, username, role, email, is_verified, google_id)
       VALUES ($1, $2, 'student', $3, true, $4) RETURNING *`,
      [name, username, email, googleId]
    );
    user = created[0];
  }

  setAuthCookie(res, user);
  res.redirect(`${appUrl}/dashboard`);
});

module.exports = router;
