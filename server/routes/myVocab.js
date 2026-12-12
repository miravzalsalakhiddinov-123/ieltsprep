// routes/myVocab.js — students' own flashcard decks.
// A student makes decks, adds cards (word · translation · own example), or
// saves words straight from a course lesson. Every query is scoped to the
// signed-in user, so one student can never see or change another's cards.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');
const { buildWordListPdf } = require('../lib/vocabPdf');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);
router.use(requireAuth);

const MAX_DECKS = 100;
const MAX_CARDS_PER_DECK = 2000;
const GUEST_MAX_CARDS = 30;
const COLORS = ['violet', 'blue', 'teal', 'amber', 'rose', 'green'];

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const cleanCard = c => ({ en: clip(c?.en, 200), tr: clip(c?.tr, 300), example: clip(c?.example, 600) });
const uid = req => req.user.userId;

async function ownDeck(req, id) {
  const { rows } = await query('SELECT * FROM vocab_decks WHERE id = $1 AND user_id = $2', [Number(id) || 0, uid(req)]);
  return rows[0] || null;
}
async function guestRoom(req, adding) {
  if (req.user.role !== 'guest') return true;
  const { rows } = await query('SELECT COUNT(*)::int AS n FROM vocab_cards WHERE user_id = $1', [uid(req)]);
  return rows[0].n + adding <= GUEST_MAX_CARDS;
}
const GUEST_FULL = { error: `The free trial keeps up to ${GUEST_MAX_CARDS} cards. Create a free account to save more.`, code: 'signup_required' };

// GET /api/my-vocab/decks — my decks with card counts.
router.get('/decks', async (req, res) => {
  const { rows } = await query(
    `SELECT d.id, d.title, d.color, d.created_at, d.updated_at,
            COUNT(c.id)::int AS cards, COUNT(c.id) FILTER (WHERE c.known)::int AS known,
            MAX(c.created_at) AS last_added
       FROM vocab_decks d LEFT JOIN vocab_cards c ON c.deck_id = d.id
      WHERE d.user_id = $1
      GROUP BY d.id ORDER BY d.updated_at DESC, d.id DESC`, [uid(req)]);
  res.json(rows);
});

// POST /api/my-vocab/decks { title }
router.post('/decks', async (req, res) => {
  const title = clip(req.body?.title, 80);
  if (!title) return res.status(400).json({ error: 'Give your deck a name.' });
  const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM vocab_decks WHERE user_id = $1', [uid(req)]);
  if (n >= MAX_DECKS) return res.status(400).json({ error: `You can have up to ${MAX_DECKS} decks.` });
  const color = COLORS.includes(req.body?.color) ? req.body.color : COLORS[n % COLORS.length];
  const { rows } = await query('INSERT INTO vocab_decks (user_id, title, color) VALUES ($1, $2, $3) RETURNING *', [uid(req), title, color]);
  res.status(201).json({ ...rows[0], cards: 0, known: 0 });
});

// PUT /api/my-vocab/decks/:id { title?, color? }
router.put('/decks/:id', async (req, res) => {
  const d = await ownDeck(req, req.params.id);
  if (!d) return res.status(404).json({ error: 'Deck not found' });
  const title = req.body?.title !== undefined ? clip(req.body.title, 80) : d.title;
  if (!title) return res.status(400).json({ error: 'Give your deck a name.' });
  const color = COLORS.includes(req.body?.color) ? req.body.color : d.color;
  const { rows } = await query('UPDATE vocab_decks SET title = $1, color = $2, updated_at = now() WHERE id = $3 AND user_id = $4 RETURNING *', [title, color, d.id, uid(req)]);
  res.json(rows[0]);
});

// DELETE /api/my-vocab/decks/:id — removes the deck and its cards.
router.delete('/decks/:id', async (req, res) => {
  const { rows } = await query('DELETE FROM vocab_decks WHERE id = $1 AND user_id = $2 RETURNING id', [Number(req.params.id) || 0, uid(req)]);
  if (!rows[0]) return res.status(404).json({ error: 'Deck not found' });
  res.json({ ok: true });
});

// GET /api/my-vocab/decks/:id — a deck with all its cards.
router.get('/decks/:id', async (req, res) => {
  const d = await ownDeck(req, req.params.id);
  if (!d) return res.status(404).json({ error: 'Deck not found' });
  const { rows } = await query(
    'SELECT id, en, tr, example, known, created_at FROM vocab_cards WHERE deck_id = $1 AND user_id = $2 ORDER BY id', [d.id, uid(req)]);
  res.json({ ...d, cards: rows });
});

async function insertCards(req, deck, list) {
  const cards = list.map(cleanCard).filter(c => c.en && c.tr);
  if (!cards.length) return { error: 'Each card needs a word and its translation.' };
  const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM vocab_cards WHERE deck_id = $1', [deck.id]);
  if (n + cards.length > MAX_CARDS_PER_DECK) return { error: `A deck can hold up to ${MAX_CARDS_PER_DECK} cards.` };
  if (!(await guestRoom(req, cards.length))) return { guest: true };
  // skip words already in this deck (same English, case-insensitive)
  const { rows: have } = await query('SELECT lower(en) AS en FROM vocab_cards WHERE deck_id = $1', [deck.id]);
  const seen = new Set(have.map(r => r.en));
  const fresh = cards.filter(c => { const k = c.en.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const out = [];
  for (const c of fresh) {
    const { rows } = await query(
      'INSERT INTO vocab_cards (deck_id, user_id, en, tr, example) VALUES ($1, $2, $3, $4, $5) RETURNING id, en, tr, example, known, created_at',
      [deck.id, uid(req), c.en, c.tr, c.example || null]);
    out.push(rows[0]);
  }
  await query('UPDATE vocab_decks SET updated_at = now() WHERE id = $1', [deck.id]);
  return { added: out, skipped: cards.length - fresh.length };
}

// POST /api/my-vocab/decks/:id/cards { cards: [{en, tr, example}] } or a single card
router.post('/decks/:id/cards', async (req, res) => {
  const d = await ownDeck(req, req.params.id);
  if (!d) return res.status(404).json({ error: 'Deck not found' });
  const list = Array.isArray(req.body?.cards) ? req.body.cards.slice(0, 500) : [req.body || {}];
  const r = await insertCards(req, d, list);
  if (r.guest) return res.status(403).json(GUEST_FULL);
  if (r.error) return res.status(400).json({ error: r.error });
  res.status(201).json(r);
});

// POST /api/my-vocab/save { deck_title, cards: [...] } — "+ add to my cards" from a
// course lesson: finds (or makes) the deck with that name and adds the words.
router.post('/save', async (req, res) => {
  const title = clip(req.body?.deck_title, 80) || 'Saved words';
  let { rows: [deck] } = await query('SELECT * FROM vocab_decks WHERE user_id = $1 AND lower(title) = lower($2) ORDER BY id LIMIT 1', [uid(req), title]);
  if (!deck) {
    const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM vocab_decks WHERE user_id = $1', [uid(req)]);
    if (n >= MAX_DECKS) return res.status(400).json({ error: `You can have up to ${MAX_DECKS} decks.` });
    ({ rows: [deck] } = await query('INSERT INTO vocab_decks (user_id, title, color) VALUES ($1, $2, $3) RETURNING *', [uid(req), title, COLORS[n % COLORS.length]]));
  }
  const list = Array.isArray(req.body?.cards) ? req.body.cards.slice(0, 200) : [];
  const r = await insertCards(req, deck, list);
  if (r.guest) return res.status(403).json(GUEST_FULL);
  if (r.error) return res.status(400).json({ error: r.error });
  res.status(201).json({ deck: { id: deck.id, title: deck.title }, ...r });
});

// GET /api/my-vocab/saved?words=a|b|c — which of these words I already saved (any deck).
router.get('/saved', async (req, res) => {
  const words = String(req.query.words || '').split('|').map(w => w.trim().toLowerCase()).filter(Boolean).slice(0, 200);
  if (!words.length) return res.json([]);
  const { rows } = await query('SELECT DISTINCT lower(en) AS en FROM vocab_cards WHERE user_id = $1 AND lower(en) = ANY($2)', [uid(req), words]);
  res.json(rows.map(r => r.en));
});

// PUT /api/my-vocab/cards/:id { en?, tr?, example?, known? }
router.put('/cards/:id', async (req, res) => {
  const { rows: [card] } = await query('SELECT * FROM vocab_cards WHERE id = $1 AND user_id = $2', [Number(req.params.id) || 0, uid(req)]);
  if (!card) return res.status(404).json({ error: 'Card not found' });
  const b = req.body || {};
  const next = cleanCard({ en: b.en ?? card.en, tr: b.tr ?? card.tr, example: b.example ?? card.example });
  if (!next.en || !next.tr) return res.status(400).json({ error: 'A card needs a word and its translation.' });
  const known = typeof b.known === 'boolean' ? b.known : card.known;
  const { rows } = await query(
    'UPDATE vocab_cards SET en = $1, tr = $2, example = $3, known = $4, updated_at = now() WHERE id = $5 AND user_id = $6 RETURNING id, en, tr, example, known, created_at',
    [next.en, next.tr, next.example || null, known, card.id, uid(req)]);
  res.json(rows[0]);
});

// PUT /api/my-vocab/decks/:id/known { known: [cardId...], learning: [cardId...] } — save a flashcard round.
router.put('/decks/:id/known', async (req, res) => {
  const d = await ownDeck(req, req.params.id);
  if (!d) return res.status(404).json({ error: 'Deck not found' });
  const ids = k => (Array.isArray(req.body?.[k]) ? req.body[k].map(Number).filter(Number.isInteger).slice(0, 2000) : []);
  const known = ids('known'), learning = ids('learning');
  if (known.length) await query('UPDATE vocab_cards SET known = true WHERE deck_id = $1 AND user_id = $2 AND id = ANY($3)', [d.id, uid(req), known]);
  if (learning.length) await query('UPDATE vocab_cards SET known = false WHERE deck_id = $1 AND user_id = $2 AND id = ANY($3)', [d.id, uid(req), learning]);
  res.json({ ok: true });
});

// GET /api/my-vocab/decks/:id/pdf — the deck as a printable word list with a self-test page.
router.get('/decks/:id/pdf', async (req, res) => {
  const d = await ownDeck(req, req.params.id);
  if (!d) return res.status(404).json({ error: 'Deck not found' });
  const [{ rows: cards }, { rows: me }] = await Promise.all([
    query('SELECT en, tr, example, known FROM vocab_cards WHERE deck_id = $1 AND user_id = $2 ORDER BY id', [d.id, uid(req)]),
    query('SELECT name FROM users WHERE id = $1', [uid(req)])
  ]);
  const pdf = await buildWordListPdf({ title: d.title, kicker: 'My flashcards', student: me[0]?.name, extra: [String(cards.filter(c => c.known).length), 'marked as known'], rows: cards.map((c, i) => ({ n: i + 1, en: c.en, tr: c.tr, example: c.example })) });
  const name = `${d.title}.pdf`.replace(/[\\/:*?"<>|]+/g, '-');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(pdf);
});

// DELETE /api/my-vocab/cards/:id
router.delete('/cards/:id', async (req, res) => {
  const { rows } = await query('DELETE FROM vocab_cards WHERE id = $1 AND user_id = $2 RETURNING deck_id', [Number(req.params.id) || 0, uid(req)]);
  if (!rows[0]) return res.status(404).json({ error: 'Card not found' });
  res.json({ ok: true });
});

// POST /api/my-vocab/quiz-results { source: 'deck:12' | 'book:5', score, total }
router.post('/quiz-results', async (req, res) => {
  const source = String(req.body?.source || '');
  if (!/^(deck|book):\d{1,9}$/.test(source)) return res.status(400).json({ error: 'Bad source' });
  const total = Math.max(0, Math.min(500, Number(req.body?.total) || 0));
  const score = Math.max(0, Math.min(total, Number(req.body?.score) || 0));
  if (!total) return res.status(400).json({ error: 'Empty quiz' });
  if (source.startsWith('deck:') && !(await ownDeck(req, source.slice(5)))) return res.status(404).json({ error: 'Deck not found' });
  await query('INSERT INTO vocab_quiz_results (user_id, source, score, total) VALUES ($1, $2, $3, $4)', [uid(req), source, score, total]);
  res.status(201).json({ ok: true });
});

// GET /api/my-vocab/quiz-results — best and last result per source.
router.get('/quiz-results', async (req, res) => {
  const { rows } = await query(
    `SELECT source, COUNT(*)::int AS tries,
            MAX(round(100.0 * score / NULLIF(total, 0)))::int AS best_pct,
            (ARRAY_AGG(score ORDER BY created_at DESC))[1] AS last_score,
            (ARRAY_AGG(total ORDER BY created_at DESC))[1] AS last_total,
            MAX(created_at) AS last_at
       FROM vocab_quiz_results WHERE user_id = $1 GROUP BY source`, [uid(req)]);
  res.json(Object.fromEntries(rows.map(r => [r.source, r])));
});

module.exports = router;
