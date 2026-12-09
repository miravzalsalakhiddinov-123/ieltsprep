// lib/grammar.js — the Grammar Bank (145 units, rules in Russian and Uzbek)
// and its diagnostic test. Content is built from grammar-content/src/*.txt by
// grammar-content/build.py; in the source, the first option of every question
// is the right one (options are shuffled before they reach the student).
const crypto = require('crypto');
let DATA = null, DIAG = null;

function data() {
  if (!DATA) {
    DATA = require('../grammar-content/grammar.json');
    DATA.byId = new Map(DATA.units.map(u => [u.id, u]));
  }
  return DATA;
}
const unit = id => data().byId.get(Number(id)) || null;

// The tense, modal, conditional and passive units carry most weight in IELTS,
// so they get two questions in the diagnostic; every other unit gets one.
const CORE_CATS = new Set(['present', 'perfect', 'future', 'modals', 'conditionals', 'passive']);

function seededShuffle(arr, seed) {
  const h = crypto.createHash('sha256').update(seed).digest();
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = h[i % h.length] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// [{ qid, unit, cat, q, options (shuffled), answer }] in book order, grouped by category.
function diagnostic() {
  if (DIAG) return DIAG;
  const d = data();
  const qs = [];
  for (const u of d.units) {
    const n = CORE_CATS.has(u.cat) ? 2 : 1;
    // pick spread-out questions of the unit (first and third when two)
    const picks = n === 2 ? [0, Math.min(2, u.quiz.length - 1)] : [1 % u.quiz.length];
    for (const k of [...new Set(picks)]) {
      const q = u.quiz[k];
      const qid = `${u.id}-${k}`;
      qs.push({ qid, unit: u.id, cat: u.cat, q: q.q, options: seededShuffle(q.options, qid), answer: q.options[0] });
    }
  }
  const sections = d.categories.map(c => ({ key: c.key, title: c.title, qids: qs.filter(q => q.cat === c.key).map(q => q.qid) })).filter(s => s.qids.length);
  DIAG = { questions: qs, byQid: new Map(qs.map(q => [q.qid, q])), sections };
  return DIAG;
}

// Grade a set of answers: overall, per category and per unit.
function grade(answers) {
  const { questions } = diagnostic();
  const cats = {}, units = {};
  let score = 0;
  for (const q of questions) {
    const ok = answers[q.qid] != null && answers[q.qid] === q.answer;
    if (ok) score++;
    cats[q.cat] = cats[q.cat] || { c: 0, t: 0 };
    cats[q.cat].t++; if (ok) cats[q.cat].c++;
    units[q.unit] = units[q.unit] || { c: 0, t: 0 };
    units[q.unit].t++; if (ok) units[q.unit].c++;
  }
  const pct = Math.round((score / questions.length) * 100);
  return { score, total: questions.length, pct, level: level(pct), cats, units };
}

// A rough guide only — a grammar test alone can't place a student exactly.
function level(pct) {
  if (pct >= 90) return 'C1+';
  if (pct >= 75) return 'B2';
  if (pct >= 58) return 'B1';
  if (pct >= 40) return 'A2';
  return 'A1';
}

module.exports = { data, unit, diagnostic, grade };
