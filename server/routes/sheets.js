const express = require('express');
const crypto = require('crypto');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { rawToBand, roundBand } = require('../lib/bands');

const router = wrapRouter(express.Router());

function newToken() { return crypto.randomBytes(12).toString('hex'); }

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

    const byUser = new Map();
    for (const a of attempts) {
      if (!byUser.has(a.user_id)) byUser.set(a.user_id, { name: a.name, sections: {} });
      byUser.get(a.user_id).sections[a.test_type] = a; // later attempt overwrites earlier
    }

    for (const [userId, u] of byUser) {
      const sec = (type, withRaw) => {
        const a = u.sections[type];
        if (!a) return null;
        if (a.status === 'pending_review') return { pending: true };
        const band = a.band_final ?? a.band_estimate;
        const out = { band: band != null ? Number(band) : null };
        if (withRaw && a.score_raw != null) { out.raw = Number(a.score_raw); out.total = a.score_total != null ? Number(a.score_total) : null; }
        return out;
      };
      const row = {
        name: u.name,
        source: 'cdi',
        listening: sec('listening', true),
        reading: sec('reading', true),
        writing: sec('writing', false),
        speaking: sec('speaking', false)
      };
      if (forAdmin) row.user_id = userId;
      rows.push(row);
    }
  }

  const { rows: paper } = await query('SELECT * FROM paper_results WHERE sheet_id = $1 ORDER BY id ASC', [sheet.id]);
  for (const p of paper) {
    const row = {
      name: p.student_name,
      source: 'paper',
      listening: p.listening_raw != null ? { raw: p.listening_raw, total: 40, band: rawToBand(p.listening_raw, 'listening') } : null,
      reading: p.reading_raw != null ? { raw: p.reading_raw, total: 40, band: rawToBand(p.reading_raw, sheet.reading_variant) } : null,
      writing: p.writing_band != null ? { band: Number(p.writing_band) } : null,
      speaking: p.speaking_band != null ? { band: Number(p.speaking_band) } : null
    };
    if (forAdmin) {
      row.paper_id = p.id;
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

  rows.sort((a, b) => {
    if (a.overall == null && b.overall != null) return 1;
    if (b.overall == null && a.overall != null) return -1;
    if (a.overall !== b.overall) return b.overall - a.overall;
    return a.name.localeCompare(b.name);
  });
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
  res.set('Cache-Control', 'no-store');
  res.json({
    title: sheet.title,
    exam_date: sheet.exam_date,
    reading_variant: sheet.reading_variant,
    rows: table
  });
});

// ---------- ADMIN ----------
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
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

router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const { title, exam_date, mock_ids, reading_variant, filter_by_date } = req.body || {};
  if (!title || !title.trim()) return res.status(400).json({ error: 'title required' });
  const variant = reading_variant === 'general' ? 'general' : 'academic';
  const { rows } = await query(
    `INSERT INTO result_sheets (title, exam_date, reading_variant, public_token, created_by, filter_by_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [title.trim(), exam_date || null, variant, newToken(), req.user.userId, !!filter_by_date && !!exam_date]
  );
  const ids = await setMockIds(rows[0].id, mock_ids);
  res.status(201).json({ ...rows[0], mock_ids: ids });
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const { title, exam_date, mock_ids, reading_variant, is_public, filter_by_date } = req.body || {};
  const { rows: cur } = await query('SELECT * FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!cur[0]) return res.status(404).json({ error: 'Not found' });
  const s = cur[0];
  const { rows } = await query(
    `UPDATE result_sheets SET title = $1, exam_date = $2, reading_variant = $3, is_public = $4, filter_by_date = $5 WHERE id = $6 RETURNING *`,
    [
      title !== undefined ? title : s.title,
      exam_date !== undefined ? (exam_date || null) : s.exam_date,
      reading_variant !== undefined ? (reading_variant === 'general' ? 'general' : 'academic') : s.reading_variant,
      is_public !== undefined ? !!is_public : s.is_public,
      filter_by_date !== undefined ? !!filter_by_date : s.filter_by_date,
      req.params.id
    ]
  );
  const ids = mock_ids !== undefined ? await setMockIds(s.id, mock_ids) : await getMockIds(s.id);
  res.json({ ...rows[0], mock_ids: ids });
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query('DELETE FROM result_sheets WHERE id = $1 RETURNING id', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.status(204).send();
});

// GET /api/sheets/:id — admin view of the combined table (same data the
// public page shows, plus ids so paper rows can be edited/deleted).
router.get('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query('SELECT * FROM result_sheets WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.json({ sheet: { ...rows[0], mock_ids: await getMockIds(rows[0].id) }, rows: await buildRows(rows[0], { forAdmin: true }) });
});

// POST /api/sheets/:id/paper  { rows: [{ student_name, listening_raw, reading_raw, writing_band, speaking_band }] }
router.post('/:id/paper', requireAuth, requireRole('admin'), async (req, res) => {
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

router.put('/paper/:rid', requireAuth, requireRole('admin'), async (req, res) => {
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

router.delete('/paper/:rid', requireAuth, requireRole('admin'), async (req, res) => {
  const { rows } = await query('DELETE FROM paper_results WHERE id = $1 RETURNING id', [req.params.rid]);
  if (!rows[0]) return res.status(404).json({ error: 'Not found' });
  res.status(204).send();
});

module.exports = router;
