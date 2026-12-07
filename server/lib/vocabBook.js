// lib/vocabBook.js — the bundled "Vocabulary = Success" book (225 tests,
// English + Russian + Uzbek), loaded once on first use.
let BOOK = null;
function book() {
  if (!BOOK) BOOK = require('../vocab-content/vocabulary-success.json');
  return BOOK;
}
const LANG_INDEX = { ru: 1, uz: 2 };
function test(n) { return book().tests[n - 1] || null; }
function words(n, lang) {
  const t = test(n);
  if (!t) return null;
  const li = LANG_INDEX[lang] || 1;
  return t.w.map((w, i) => ({ n: i + 1, en: w[0], tr: w[li] }));
}
module.exports = { book, test, words, LANG_INDEX };
