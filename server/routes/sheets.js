const express = require('express');
const crypto = require('crypto');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { rawToBand, roundBand } = require('../lib/bands');

const router = wrapRouter(express.Router());

// Self-applying schema: this project's migrations are run by hand, so make the
// two additions this file depends on idempotent and apply them once per server
// process, before any sheets request. A no-op if the migration was already run.
let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await query('ALTER TABLE result_sheets ADD COLUMN IF NOT EXISTS anonymous BOOLEAN NOT NULL DEFAULT false');
      await query(`CREATE TABLE IF NOT EXISTS sheet_overrides (
        sheet_id INTEGER NOT NULL REFERENCES result_sheets(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        listening_raw INTEGER,
        reading_raw INTEGER,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (sheet_id, user_id)
      )`);
      // Per-sheet display name for a platform (CDI) student; NULL = use the account name.
      await query('ALTER TABLE sheet_overrides ADD COLUMN IF NOT EXISTS display_name TEXT');
      // hidden = teacher removed this platform student from this sheet (their attempts are untouched).
      await query('ALTER TABLE sheet_overrides ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false');
    })().catch(err => { schemaReady = null; throw err; }); // retry next request if it failed
  }
  return schemaReady;
}
router.use(async (req, res, next) => {
  try { await ensureSchema(); next(); }
  catch (err) {
    console.error('[sheets] schema check failed:', err.message);
    res.status(500).json({ error: 'Database needs updating: run server/db/migrations/2026-08-12-sheet-overrides-and-anonymous.sql in the Supabase SQL Editor. (' + err.message + ')' });
  }
});

function newToken() { return crypto.randomBytes(12).toString('hex'); }

// Anonymous codes: stable per student per sheet, derived from a server secret so
// nobody can work out a name from a code (or vice-versa) without the server.
// Alphabet skips look-alikes (0/O, 1/I/L) so codes are easy to read out.
const CODE_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function codeFor(sheetId, key, bump = 0) {
  const h = crypto.createHmac('sha256', CODE_SECRET).update(`${sheetId}:${key}:${bump}`).digest();
  let out = '';
  for (let i = 0; i < 5; i++) out += ALPHABET[h[i] % ALPHABET.length];
  return out;
}
// Gives every row a unique code. Rows are keyed 'u<userId>' (platform) or
// 'p<paperId>' (paper); a collision (very rare) bumps the later key.
function assignCodes(sheetId, rows) {
  const used = new Set();
  for (const r of rows) {
    const key = r.user_id != null ? 'u' + r.user_id : 'p' + r.paper_id;
    let bump = 0, c = codeFor(sheetId, key, bump);
    while (used.has(c)) c = codeFor(sheetId, key, ++bump);
    used.add(c);
    r.code = c;
  }
}

function numOrNull(v, min, max) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (Number.isNaN(n) || n < min || n > max) return undefined; // undefined = invalid
  return n;
}

async function getMockIds(sheetId) {
  const { rows } = await query('SELECT mock_id FROM result_sheet_mocks WHERE sheet_id = $1 ORDER BY mock_id', [sheetId]);
  return rows.map(x => x.mock_id);
}

// Replaces the set of CDI mock bundles included in a sheet.
async function setMockIds(sheetId, ids) {
  const clean = [...new Set((Array.isArray(ids) ? ids : []).map(n => parseInt(n, 10)).filter(n => Number.isInteger(n)))];
  await query('DELETE FROM result_sheet_mocks WHERE sheet_id = $1', [sheetId]);
  for (const id of clean) {
    await query('INSERT INTO result_sheet_mocks (sheet_id, mock_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [sheetId, id]);
  }
  return clean;
}

// Builds the combined table for a sheet: platform (CDI) students pulled live
// from attempts, plus the paper rows typed in by the teacher.
// CDI rows only show a section once the teacher has released it (status is
// no longer 'pending_review'), same rule the student's own results page uses.
async function buildRows(sheet, { forAdmin = false } = {}) {
  const rows = [];

  // user_id -> { name, sections: {type: attempt}, override }
  const byUser = new Map();

  const mockIds = await getMockIds(sheet.id);
  if (mockIds.length) {
    const { rows: attempts } = await query(
      `SELECT a.id, a.user_id, a.test_type, a.score_raw, a.score_total, a.band_estimate, a.band_final, a.status, a.finished_at, u.name
       FROM attempts a JOIN users u ON u.id = a.user_id
       WHERE a.mock_id = ANY($1::int[])
         AND ($2::date IS NULL OR (a.finished_at AT TIME ZONE 'Asia/Tashkent')::date = $2::date)
       ORDER BY a.finished_at ASC`,
      [mockIds, sheet.filter_by_date ? sheet.exam_date : null]
    );
    for (const a of attempts) {
      if (!byUser.has(a.user_id)) byUser.set(a.user_id, { name: a.name, sections: {}, override: null });
      byUser.get(a.user_id).sections[a.test_type] = a; // later attempt overwrites earlier
    }
  }

  // Teacher overrides: replace a CDI student's Listening/Reading raw score on
  // this sheet, or add a CDI student who never submitted anything.
  const { rows: overrides } = await query(
    `SELECT o.user_id, o.listening_raw, o.reading_raw, o.display_name, o.hidden, u.name
     FROM sheet_overrides o JOIN users u ON u.id = o.user_id WHERE o.sheet_id = $1`,
    [sheet.id]
  );
  for (const o of overrides) {
    if (!byUser.has(o.user_id)) byUser.set(o.user_id, { name: o.name, sections: {}, override: null });
    byUser.get(o.user_id).override = o;
  }

  const hiddenCdi = [];
  for (const [userId, u] of byUser) {
    if (u.override && u.override.hidden) { hiddenCdi.push({ user_id: userId, name: u.override.display_name || u.name }); continue; }
    const sec = (type, withRaw) => {
      const a = u.sections[type];
      if (!a) return null;
      if (a.status === 'pending_review') return { pending: true };
      const band = a.band_final ?? a.band_estimate;
      const out = { band: band != null ? Number(band) : null };
      if (withRaw && a.score_raw != null) { out.raw = Number(a.score_raw); out.total = a.score_total != null ? Number(a.score_total) : null; }
      return out;
    };
    const ov = u.override;
    const forced = (raw, kind) => ({ raw, total: 40, band: rawToBand(raw, kind) });
    const row = {
      user_id: userId,
      name: (ov && ov.display_name) || u.name,
      source: 'cdi',
      listening: ov && ov.listening_raw != null ? forced(ov.listening_raw, 'listening') : sec('listening', true),
      reading: ov && ov.reading_raw != null ? forced(ov.reading_raw, sheet.reading_variant) : sec('reading', true),
      writing: sec('writing', false),
      speaking: sec('speaking', false)
    };
    if (forAdmin) {
      row.override = ov ? { listening_raw: ov.listening_raw, reading_raw: ov.reading_raw, display_name: ov.display_name || null } : null;
      row.account_name = u.name;
      row.own = {
        listening_raw: u.sections.listening && u.sections.listening.status !== 'pending_review' && u.sections.listening.score_raw != null ? Number(u.sections.listening.score_raw) : null,
        reading_raw: u.sections.reading && u.sections.reading.status !== 'pending_review' && u.sections.reading.score_raw != null ? Number(u.sections.reading.score_raw) : null
      };
      row.has_attempt = Object.keys(u.sections).length > 0;
    }
    rows.push(row);
  }

  const { rows: paper } = await query('SELECT * FROM paper_results WHERE sheet_id = $1 ORDER BY id ASC', [sheet.id]);
  for (const p of paper) {
    const row = {
      paper_id: p.id,
      name: p.student_name,
      source: 'paper',
      listening: p.listening_raw != null ? { raw: p.listening_raw, total: 40, band: rawToBand(p.listening_raw, 'listening') } : null,
      reading: p.reading_raw != null ? { raw: p.reading_raw, total: 40, band: rawToBand(p.reading_raw, sheet.reading_variant) } : null,
      writing: p.writing_band != null ? { band: Number(p.writing_band) } : null,
      speaking: p.speaking_band != null ? { band: Number(p.speaking_band) } : null
    };
    if (forAdmin) {
      row.listening_raw = p.listening_raw;
      row.reading_raw = p.reading_raw;
      row.writing_band = p.writing_band;
      row.speaking_band = p.speaking_band;
    }
    rows.push(row);
  }

  // Overall: needs Listening + Reading + Writing; Speaking is averaged in
  // when it exists.
  for (const r of rows) {
    const b = k => (r[k] && r[k].band != null ? r[k].band : null);
    const l = b('listening'), rd = b('reading'), w = b('writing'), s = b('speaking');
    if (l != null && rd != null && w != null) {
      const parts = [l, rd, w];
      if (s != null) parts.push(s);
      r.overall = roundBand(parts.reduce((x, y) => x + y, 0) / parts.length);
    } else {
      r.overall = null;
    }
  }

  assignCodes(sheet.id, rows);

  // Ties are broken by code on anonymous sheets: sorting ties by name would
  // quietly leak alphabetical order of the names.
  rows.sort((a, b) => {
    if (a.overall == null && b.overall != null) return 1;
    if (b.overall == null && a.overall != null) return -1;
    if (a.overall !== b.overall) return b.overall - a.overall;
    return sheet.anonymous ? a.code.localeCompare(b.code) : a.name.localeCompare(b.name);
  });

  // user_id / paper_id are internal: only the admin view keeps them.
  if (!forAdmin) for (const r of rows) { delete r.user_id; delete r.paper_id; }
  rows.hiddenCdi = hiddenCdi; // admin-only (a property on the array is not serialised by res.json)
  return rows;
}

// ---------- PUBLIC (no login) ----------
// GET /api/sheets/public/:token — registered before /:id so it's never
// swallowed by it. Exposes names + scores only (no ids, usernames or emails).
router.get('/public/:token', async (req, res) => {
  const { rows } = await query('SELECT * FROM result_sheets WHERE public_token = $1', [req.params.token]);
  const sheet = rows[0];
  if (!sheet || !sheet.is_public) return res.status(404).json({ error: 'This results link is not available.' });
  const table = await buildRows(sheet);
  if (sheet.anonymous) for (const r of table) delete r.name;
  else for (const r of table) delete r.code; // codes only exist for anonymous sheets
  res.set('Cache-Control', 'no-store');
  res.json({
    title: sheet.title,
    exam_date: sheet.exam_date,
    reading_variant: sheet.reading_variant,
    anonymous: !!sheet.anonymous,
    rows: table
  });
});

// GET /api/sheets/public/:token/mine — a logged-in student finds out which
// anonymous code is theirs on this sheet. Only ever returns the caller's own
// code; paper students (no account) get theirs from the teacher.
router.get('/public/:token/mine', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM result_sheets WHERE public_token = $1', [req.params.token]);
  const sheet = rows[0];
  if (!sheet || !sheet.is_public) return res.status(404).json({ error: 'This results link is not available.' });
  if (!sheet.anonymous) return res.json({ code: null });
  const table = await buildRows(sheet, { forAdmin: true });
  const mine = table.find(r => r.user_id === req.user.userId);
  res.set('Cache-Control', 'no-store');
  res.json({ code: mine ? mine.code : null });
});

// ---------- ADMIN ----------
router.get('/', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query(
    `SELECT s.*,
            COALESCE(array_agg(m.id ORDER BY m.id) FILTER (WHERE m.id IS NOT NULL), '{}') AS mock_ids,
            COALESCE(array_agg(m.title ORDER BY m.id) FILTER (WHERE m.id IS NOT NULL), '{}') AS mock_titles,
            (SELECT COUNT(*) FROM paper_results p WHERE p.sheet_id = s.id)::int AS paper_count
     FROM result_sheets s
     LEFT JOIN result_sheet_mocks sm ON sm.sheet_id = s.id
     LEFT JOIN mocks m ON m.id = sm.mock_id
     GROUP BY s.id
     ORDER BY COALESCE(s.exam_date, s.created_at::date) DESC, s.id DESC`
  );
  res.json(rows);
});

router.post('/', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { title, exam_date, mock_ids, reading_variant, filter_by_date, anonymous } = req.body || {};
  if (!title || !title.trim()) return res.status(400).json({ error: 'title required' });
  const variant = reading_variant === 'general' ? 'general' : 'academic';
  const { rows } = await query(
    `INSERT INTO result_sheets (title, exam_date, reading_variant, public_token, created_by, filter_by_date, anonymous)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [title.trim(), exam_date || null, variant, newToken(), req.user.userId, !!filter_by_date && !!exam_date, !!anonymous]
  );
  const ids = await setMockIds(rows[0].id, mock_ids);
  res.status(201).json({ ...rows[0], mock_ids: ids });
});

router.put('/:id', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { title, exam_date, mock_ids, reading_variant, is_public, filter_by_date, anonymous } = req.body || {};
  const { rows: cur } = await query('SELECT * FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const s = cur[0];
  const { rows } = await query(
    `UPDATE result_sheets SET title = $1, exam_date = $2, reading_variant = $3, is_public = $4, filter_by_date = $5, anonymous = $6 WHERE id = $7 RETURNING *`,
    [
      title !== undefined ? title : s.title,
      exam_date !== undefined ? (exam_date || null) : s.exam_date,
      reading_variant !== undefined ? (reading_variant === 'general' ? 'general' : 'academic') : s.reading_variant,
      is_public !== undefined ? !!is_public : s.is_public,
      filter_by_date !== undefined ? !!filter_by_date : s.filter_by_date,
      anonymous !== undefined ? !!anonymous : s.anonymous,
      req.params.id
    ]
  );
  const ids = mock_ids !== undefined ? await setMockIds(s.id, mock_ids) : await getMockIds(s.id);
  res.json({ ...rows[0], mock_ids: ids });
});

router.delete('/:id', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query('DELETE FROM result_sheets WHERE id = $1 RETURNING id', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.status(204).send();
});

// GET /api/sheets/:id — admin view of the combined table (same data the
// public page shows, plus ids so paper rows can be edited/deleted).
router.get('/:id', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query('SELECT * FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  const tbl = await buildRows(rows[0], { forAdmin: true });
  res.json({ sheet: { ...rows[0], mock_ids: await getMockIds(rows[0].id) }, rows: tbl, hidden: tbl.hiddenCdi });
});

// POST /api/sheets/:id/paper  { rows: [{ student_name, listening_raw, reading_raw, writing_band, speaking_band }] }
router.post('/:id/paper', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows: found } = await query('SELECT id FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!found[0]) return res.status(404).json({ error: 'Not found' });
  const input = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!input.length) return res.status(400).json({ error: 'No rows provided' });

  const clean = [];
  for (const [i, r] of input.entries()) {
    const name = (r.student_name || '').trim();
    if (!name) return res.status(400).json({ error: `Row ${i + 1}: name is required` });
    const l = numOrNull(r.listening_raw, 0, 40);
    const rd = numOrNull(r.reading_raw, 0, 40);
    const w = numOrNull(r.writing_band, 0, 9);
    const s = numOrNull(r.speaking_band, 0, 9);
    if (l === undefined) return res.status(400).json({ error: `Row ${i + 1} (${name}): listening must be 0–40` });
    if (rd === undefined) return res.status(400).json({ error: `Row ${i + 1} (${name}): reading must be 0–40` });
    if (w === undefined) return res.status(400).json({ error: `Row ${i + 1} (${name}): writing band must be 0–9` });
    if (s === undefined) return res.status(400).json({ error: `Row ${i + 1} (${name}): speaking band must be 0–9` });
    clean.push([name, l, rd, w, s]);
  }
  for (const c of clean) {
    await query(
      `INSERT INTO paper_results (sheet_id, student_name, listening_raw, reading_raw, writing_band, speaking_band)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.params.id, ...c]
    );
  }
  res.status(201).json({ added: clean.length });
});

router.put('/paper/:rid', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const b = req.body || {};
  const name = (b.student_name || '').trim();
  if (!name) return res.status(400).json({ error: 'name required' });
  const l = numOrNull(b.listening_raw, 0, 40), rd = numOrNull(b.reading_raw, 0, 40);
  const w = numOrNull(b.writing_band, 0, 9), s = numOrNull(b.speaking_band, 0, 9);
  if ([l, rd, w, s].includes(undefined)) return res.status(400).json({ error: 'Invalid score value' });
  const { rows } = await query(
    `UPDATE paper_results SET student_name = $1, listening_raw = $2, reading_raw = $3, writing_band = $4, speaking_band = $5
     WHERE id = $6 RETURNING id`,
    [name, l, rd, w, s, req.params.rid]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

router.delete('/paper/:rid', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows } = await query('DELETE FROM paper_results WHERE id = $1 RETURNING id', [req.params.rid]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.status(204).send();
});

// PUT /api/sheets/:id/override  { user_id, listening_raw, reading_raw }
// Sets (or clears, with blanks) the Listening/Reading raw score shown for a
// platform student on THIS sheet only. Also how you add a CDI student who
// never submitted: pick them, type their scores. The student's own attempts
// and their personal results page are not changed.
router.put('/:id/override', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const { rows: found } = await query('SELECT id FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!found[0]) return res.status(404).json({ error: 'Not found' });
  const userId = parseInt(req.body?.user_id, 10);
  if (!Number.isInteger(userId)) return res.status(400).json({ error: 'user_id required' });
  const { rows: u } = await query("SELECT id FROM users WHERE id = $1 AND role = 'student'", [userId]);
  if (!u[0]) return res.status(404).json({ error: 'Student not found' });
  const l = numOrNull(req.body?.listening_raw, 0, 40);
  const rd = numOrNull(req.body?.reading_raw, 0, 40);
  if (l === undefined) return res.status(400).json({ error: 'Listening must be 0–40' });
  if (rd === undefined) return res.status(400).json({ error: 'Reading must be 0–40' });
  // Optional per-sheet display name (the student's account name is untouched).
  const dn = typeof req.body?.display_name === 'string' ? req.body.display_name.trim().slice(0, 120) : '';
  const displayName = dn || null;
  if (l == null && rd == null && !displayName) {
    await query('DELETE FROM sheet_overrides WHERE sheet_id = $1 AND user_id = $2', [req.params.id, userId]);
    return res.json({ ok: true, cleared: true });
  }
  await query(
    `INSERT INTO sheet_overrides (sheet_id, user_id, listening_raw, reading_raw, display_name)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (sheet_id, user_id) DO UPDATE
       SET listening_raw = EXCLUDED.listening_raw, reading_raw = EXCLUDED.reading_raw,
           display_name = EXCLUDED.display_name, hidden = false, updated_at = now()`,
    [req.params.id, userId, l, rd, displayName]
  );
  res.json({ ok: true });
});

// PUT /api/sheets/:id/override/:userId/hidden  { hidden: true|false } — remove a platform
// student from this sheet's table (or bring them back). Only affects this sheet.
router.put('/:id/override/:userId/hidden', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  const hidden = !!req.body?.hidden;
  await query(
    `INSERT INTO sheet_overrides (sheet_id, user_id, hidden) VALUES ($1, $2, $3)
     ON CONFLICT (sheet_id, user_id) DO UPDATE SET hidden = EXCLUDED.hidden, updated_at = now()`,
    [req.params.id, req.params.userId, hidden]
  );
  if (!hidden) { // nothing else customised -> drop the now-empty override row
    await query(`DELETE FROM sheet_overrides WHERE sheet_id = $1 AND user_id = $2
                 AND listening_raw IS NULL AND reading_raw IS NULL AND display_name IS NULL AND hidden = false`,
                [req.params.id, req.params.userId]);
  }
  res.json({ ok: true });
});

// DELETE /api/sheets/:id/override/:userId — drop the override (a student who
// only existed because of it disappears from the sheet again).
router.delete('/:id/override/:userId', requireAuth, requireRole('admin', 'assistant'), async (req, res) => {
  await query('DELETE FROM sheet_overrides WHERE sheet_id = $1 AND user_id = $2', [req.params.id, req.params.userId]);
  res.status(204).send();
});

module.exports = router;
