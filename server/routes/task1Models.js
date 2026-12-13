// routes/task1Models.js — the teachers' model Task 1 reports (chart + full report).
// Read-only content bundled in server/assets/task1-models. Signed-in users
// only; free-trial guests can open the first few.
const express = require('express');
const path = require('path');
const fs = require('fs');
const { requireAuth } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const trial = require('../lib/trial');

const DIR = path.join(__dirname, '..', 'assets', 'task1-models');
const GUEST_OPEN = 3;
let DATA = null;
const data = () => (DATA = DATA || JSON.parse(fs.readFileSync(path.join(DIR, 'reports.json'), 'utf8')));

const router = wrapRouter(express.Router());
router.use(requireAuth);

// GET /api/task1-models — the list (no report text)
router.get('/', (req, res) => {
  const guest = trial.isGuest(req.user);
  res.json(data().reports.map((r, i) => ({
    id: r.id, type: r.type, title: r.title, years: r.years, words: r.words, img: r.img, w: r.w, h: r.h,
    locked: guest && i >= GUEST_OPEN
  })));
});

// GET /api/task1-models/:id — one report
router.get('/:id(\\d+)', (req, res) => {
  const list = data().reports;
  const i = list.findIndex(r => r.id === Number(req.params.id));
  if (i < 0) return res.status(404).json({ error: 'Report not found' });
  if (trial.isGuest(req.user) && i >= GUEST_OPEN) return res.status(403).json(trial.SIGNUP('Create a free account to read all the model reports.'));
  res.json({ ...list[i], prev: list[i - 1]?.id || null, next: list[i + 1]?.id || null, index: i + 1, total: list.length });
});

// GET /api/task1-models/img/:file — the chart picture
router.get('/img/:file', (req, res) => {
  const f = req.params.file;
  if (!/^m\d{3}\.webp$/.test(f)) return res.status(400).end();
  const p = path.join(DIR, f);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=604800');
  res.type('image/webp').sendFile(p);
});

module.exports = router;
