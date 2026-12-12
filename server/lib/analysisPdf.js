// lib/analysisPdf.js — turns a student's analysis (keyword table,
// translations, distractors, notes) into a small A4 PDF. Text only; the
// DejaVu fonts are subset by pdfkit so Russian/Uzbek translations display
// and the file stays small (usually 20–60 KB).
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_BOLD = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
const ACCENT = '#5651c9';
const MUTED = '#6b6a66';
const LINE = '#dedcd6';
const SOFT = '#f3f2fb';

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const fmtTime = secs => {
  const s = Math.max(0, Math.round(secs || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min ${s % 60} s`;
};


// ---- the test text with the student's marks ----
// blocks: [{ h, segs: [{ t, s: 'tr pair dis hl note', l: label above, g: tag, c: colour, a: answer, n: note }] }]
const MARK_STYLE = { hl: '#fde68a', pair: null, dis: '#dc2626', note: '#0284c7' };
function drawMarkedText(doc, blocks, W, ensureFn) {
  const X0 = 40, SIZE = 10.2, LABEL = 6.8, LH = SIZE * 1.42;
  for (const b of blocks.slice(0, 1500)) {
    const size = b.h ? 12 : SIZE;
    // break each segment into words, remembering which segment they came from
    const toks = [];
    b.segs.forEach(sg => {
      const words = String(sg.t || '').match(/\S+\s*|\s+/g) || [];
      words.forEach((w, i) => toks.push({ w, sg, first: i === 0, last: i === words.length - 1 }));
    });
    // lay out lines
    const lines = []; let line = []; let x = 0;
    for (const tk of toks) {
      const font = b.h || tk.sg.a ? 'bold' : 'body';
      doc.font(font).fontSize(size);
      const wFull = doc.widthOfString(tk.w);
      const wWord = doc.widthOfString(tk.w.trimEnd());
      if (line.length && x + wWord > W) { lines.push(line); line = []; x = 0; if (!tk.w.trim()) continue; }
      line.push({ ...tk, x, wWord, font });
      x += wFull;
      if (tk.last && tk.sg.g) { doc.font('bold').fontSize(6.5); x += doc.widthOfString(tk.sg.g) + 1.5; }
    }
    if (line.length) lines.push(line);
    for (const ln of lines) {
      const hasLabel = ln.some(t => t.first && t.sg.l);
      const h = (b.h ? 12 * 1.4 : LH) + (hasLabel ? LABEL + 2.5 : 0);
      ensureFn(h + 2);
      const top = doc.y;
      const base = top + (hasLabel ? LABEL + 2.5 : 0);
      let labelEnd = -Infinity;
      for (const t of ln) {
        const st = (t.sg.s || '').split(' ');
        const x = X0 + t.x;
        const col = t.sg.c || '#5651c9';
        if (st.includes('hl')) doc.rect(x - 0.5, base - 0.5, t.wWord + 1, size * 1.2).fill(MARK_STYLE.hl);
        if (st.includes('pair')) doc.rect(x - 0.5, base - 0.5, t.wWord + 1, size * 1.2).fillOpacity(0.16).fill(col).fillOpacity(1);
        if (st.includes('tr')) doc.rect(x - 0.5, base - 0.5, t.wWord + 1, size * 1.2).fillOpacity(0.08).fill('#5651c9').fillOpacity(1);
        doc.font(t.font).fontSize(size).fillColor(t.sg.a ? '#1d4ed8' : '#1c1b19').text(t.w, x, base, { lineBreak: false });
        const uy = base + size * 1.12;
        if (st.includes('pair')) doc.moveTo(x, uy).lineTo(x + t.wWord, uy).lineWidth(1.1).strokeColor(col).stroke();
        if (st.includes('tr')) doc.moveTo(x, uy).lineTo(x + t.wWord, uy).lineWidth(0.6).dash(1, { space: 1.2 }).strokeColor('#5651c9').stroke().undash();
        if (st.includes('note')) doc.moveTo(x, uy).lineTo(x + t.wWord, uy).lineWidth(0.9).dash(1.5, { space: 1.5 }).strokeColor(MARK_STYLE.note).stroke().undash();
        if (st.includes('dis')) { const my = base + size * 0.58; doc.moveTo(x, my).lineTo(x + t.wWord, my).lineWidth(1.1).strokeColor(MARK_STYLE.dis).stroke(); }
        if (t.first && t.sg.l) {
          doc.font('bold').fontSize(LABEL);
          const lx = Math.max(x, labelEnd + 3);
          const lw = doc.widthOfString(t.sg.l);
          doc.fillColor('#4338ca').text(t.sg.l, lx, top, { lineBreak: false });
          labelEnd = lx + lw;
        }
        if (t.last && t.sg.g) {
          doc.font('bold').fontSize(6.5).fillColor(col).text(t.sg.g, x + t.wWord + 1, base - 2, { lineBreak: false });
        }
      }
      doc.x = X0; doc.y = top + h;
    }
    doc.y += b.h ? 4 : 5;
  }
}

const REASONS = {
  vocab: 'Didn’t know the words', paraphrase: 'Missed the paraphrase', distractor: 'Fell for a distractor',
  question: 'Misread the question', spelling: 'Spelling / word form', audio: 'Missed it in the audio', time: 'No time / guessed'
};
const OK = '#15803d', BAD = '#b91c1c', WARN = '#b45309', INK = '#1c1b19';
const fmtAns = v => Array.isArray(v) ? v.join(' / ') : clean(String(v ?? '').replace(/\|/g, ' / '));

function buildAnalysisPdf({ title, subtitle, student, data, hideKey = false }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, compress: true, bufferPages: true, info: { Title: title, Author: student || 'IELTS Prep' } });
  doc.registerFont('body', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const W = doc.page.width - 80;
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const ensure = h => { if (doc.y + h > doc.page.height - 56) doc.addPage(); };
  const heading = (text, count, sub) => {
    ensure(54);
    doc.y += 12;
    const y = doc.y;
    doc.rect(40, y + 1, 3, 13).fill(ACCENT);
    doc.font('bold').fontSize(12).fillColor(INK).text(text, 49, y, { continued: count != null });
    if (count != null) doc.font('body').fontSize(10).fillColor(MUTED).text(`  ${count}`);
    if (sub) doc.font('body').fontSize(8.5).fillColor(MUTED).text(sub, 49, doc.y + 1, { width: W - 9 });
    doc.x = 40; doc.y += 6;
  };
  // generic table
  function table(cols, rows, opts = {}) {
    const pad = opts.pad || 4.5, size = opts.size || 9;
    const draw = (cells, o = {}) => {
      if (o.span) {
        if (doc.y + 40 > doc.page.height - 56) doc.addPage();
        const y = doc.y;
        doc.rect(40, y, W, 16).fill('#f6f5ff');
        doc.font('bold').fontSize(8.5).fillColor(ACCENT).text(o.span, 40 + pad, y + 4, { width: W - pad * 2, lineBreak: false });
        doc.x = 40; doc.y = y + 16; return;
      }
      doc.font(o.bold ? 'bold' : 'body').fontSize(o.size || size);
      const h = Math.max(...cols.map((c, i) => doc.heightOfString(String(cells[i] ?? '') || ' ', { width: c.w - pad * 2 }))) + pad * 2;
      if (doc.y + h > doc.page.height - 56) { doc.addPage(); if (!o.head && opts.head !== false) draw(cols.map(c => c.label), { bold: true, fill: SOFT, color: ACCENT, size: 8, head: true }); }
      const y = doc.y;
      if (o.fill) doc.rect(40, y, W, h).fill(o.fill);
      let x = 40;
      cols.forEach((c, i) => {
        const col = (o.colors && o.colors[i]) || o.color || INK;
        doc.fillColor(col).font((o.boldCols && o.boldCols.includes(i)) || o.bold ? 'bold' : 'body').fontSize(o.size || size)
          .text(String(cells[i] ?? ''), x + pad, y + pad, { width: c.w - pad * 2 });
        x += c.w;
      });
      doc.moveTo(40, y + h).lineTo(40 + W, y + h).lineWidth(0.4).strokeColor(LINE).stroke();
      doc.x = 40; doc.y = y + h;
    };
    if (opts.head !== false) draw(cols.map(c => c.label), { bold: true, fill: SOFT, color: ACCENT, size: 8, head: true });
    rows.forEach(r => draw(r.cells, r));
  }

  // ---- header band ----
  doc.rect(0, 0, doc.page.width, 92).fill(ACCENT);
  doc.font('bold').fontSize(8).fillColor('#c7c5f3').text('ANALYSIS STUDIO', 40, 22, { characterSpacing: 1.2 });
  doc.font('bold').fontSize(17).fillColor('#ffffff').text(title, 40, 34, { width: W });
  const meta = [subtitle, student, new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean);
  doc.font('body').fontSize(9).fillColor('#e0dffa').text(meta.join('  ·  '), 40, doc.y + 2, { width: W });
  doc.y = 108;

  const marks = Array.isArray(data.marks) ? data.marks : [];
  const keywords = (Array.isArray(data.keywords) ? data.keywords : []).filter(k => clean(k.question) || clean(k.passage) || clean(k.translation) || clean(k.note));
  const review = Array.isArray(data.review) ? data.review.filter(r => r && r.q != null).slice(0, 80) : [];
  const reasons = data.reasons && typeof data.reasons === 'object' ? data.reasons : {};
  const trans = marks.filter(m => m.type === 'translation');
  const traps = marks.filter(m => m.type === 'distractor');

  // ---- stat cards ----
  const stats = [];
  const sc = data.attempt && data.attempt.total ? data.attempt : (data.result && data.result.total ? data.result : null);
  if (sc) stats.push([`${sc.correct}/${sc.total}`, data.attempt ? 'test score' : 'studio check']);
  else if (review.length) stats.push([`${review.filter(r => r.correct).length}/${review.length}`, 'correct']);
  if (data.attempt && data.attempt.band != null) stats.push([String(data.attempt.band), 'band']);
  if (data.seconds >= 60) stats.push([fmtTime(data.seconds).replace(/ \d+ s$/, ''), 'time spent']);
  stats.push([String(keywords.length), 'keyword pairs'], [String(trans.length), 'words translated'], [String(traps.length), 'traps found']);
  const cw = (W - (stats.length - 1) * 8) / stats.length;
  const y0 = doc.y;
  stats.forEach(([v, l], i) => {
    const x = 40 + i * (cw + 8);
    doc.roundedRect(x, y0, cw, 44, 6).lineWidth(0.6).fillAndStroke('#ffffff', LINE);
    doc.font('bold').fontSize(14).fillColor(INK).text(v, x, y0 + 8, { width: cw, align: 'center', lineBreak: false });
    doc.font('body').fontSize(7.5).fillColor(MUTED).text(l, x, y0 + 28, { width: cw, align: 'center', lineBreak: false });
  });
  doc.y = y0 + 52; doc.x = 40;

  // ---- why I lost marks ----
  const wrong = review.filter(r => !r.correct);
  const tagged = Object.keys(REASONS).map(k => [k, wrong.filter(r => reasons[r.q] === k).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  if (tagged.length) {
    heading('Why I lost marks', `${wrong.length} mistake${wrong.length === 1 ? '' : 's'}`);
    const max = Math.max(...tagged.map(t => t[1]));
    tagged.forEach(([k, n]) => {
      ensure(16);
      const y = doc.y;
      doc.font('body').fontSize(9).fillColor(INK).text(REASONS[k], 40, y, { width: 150 });
      doc.roundedRect(195, y + 2, W - 190, 7, 3.5).fill('#f1f0ec');
      doc.roundedRect(195, y + 2, Math.max(7, (W - 190) * (n / max)), 7, 3.5).fill('#f59e0b');
      doc.font('bold').fontSize(9).fillColor(INK).text(String(n), 40 + W - 20, y, { width: 20, align: 'right' });
      doc.y = y + 15;
    });
  }

  // ---- my answers ----
  if (review.length) {
    const right = review.filter(r => r.correct).length;
    heading('My answers', `${right}/${review.length} correct`, hideKey ? 'Trainer task — correct answers are not shown.' : null);
    const cols = hideKey
      ? [{ label: 'Q', w: 34 }, { label: 'My answer', w: W - 34 - 46 - 150 }, { label: '', w: 46 }, { label: 'Why I lost the mark', w: 150 }]
      : [{ label: 'Q', w: 34 }, { label: 'My answer', w: (W - 34 - 46 - 130) * 0.5 }, { label: 'Correct answer', w: (W - 34 - 46 - 130) * 0.5 }, { label: '', w: 46 }, { label: 'Why I lost the mark', w: 130 }];
    let lastPart = null;
    const rows = [];
    review.forEach(r => {
      if (r.part != null && r.part !== lastPart && new Set(review.map(x => x.part)).size > 1) {
        lastPart = r.part;
        const pn = /^\d+$/.test(String(r.part)) ? `${subtitle && /Listening/.test(subtitle) ? 'Part' : 'Passage'} ${r.part}` : String(r.part);
        rows.push({ span: pn });
      }
      const given = r.answer != null && r.answer !== '' ? fmtAns(r.answer) : '—';
      const why = !r.correct && reasons[r.q] ? REASONS[reasons[r.q]] || '' : '';
      const mark = r.correct ? '✓' : '✗';
      const cells = hideKey ? [String(r.q), given, mark, why] : [String(r.q), given, r.correct ? '' : fmtAns(r.key), mark, why];
      const colors = hideKey ? [MUTED, r.correct ? INK : BAD, r.correct ? OK : BAD, WARN] : [MUTED, r.correct ? INK : BAD, OK, r.correct ? OK : BAD, WARN];
      rows.push({ cells, colors, boldCols: hideKey ? [2] : [3], size: 8.6 });
    });
    table(cols, rows, { pad: 3.2 });
  }

  // ---- keyword table ----
  if (keywords.length) {
    heading('Keyword table — synonyms & paraphrasing', keywords.length);
    table([
      { label: '#', w: 30 },
      { label: 'Question / keyword', w: (W - 30) * 0.27 },
      { label: 'In the text (synonym / paraphrase)', w: (W - 30) * 0.31 },
      { label: 'Translation', w: (W - 30) * 0.2 },
      { label: 'Note', w: (W - 30) * 0.22 }
    ], keywords.map(k => ({ cells: [k.q ? `Q${k.q}` : '–', clean(k.question), clean(k.passage), clean(k.translation), clean(k.note)], boldCols: [2] })));
  }

  // ---- glossary ----
  if (trans.length) {
    heading('My words — translations', trans.length);
    table([{ label: 'Word / phrase', w: W * 0.5 }, { label: 'Translation', w: W * 0.5 }],
      trans.map(m => ({ cells: [clean(m.quote), clean(m.text)], boldCols: [0] })));
  }
  if (traps.length) {
    heading('Distractors — why these options are wrong', traps.length);
    table([{ label: 'Option / words', w: W * 0.45 }, { label: 'Why it is wrong', w: W * 0.55 }],
      traps.map(m => ({ cells: [clean(m.quote), clean(m.text) || 'eliminated'], colors: [BAD, INK] })));
  }
  const notes = marks.filter(m => m.type === 'note');
  if (notes.length) {
    heading('Notes on the text', notes.length);
    table([{ label: 'Words', w: W * 0.4 }, { label: 'My note', w: W * 0.6 }], notes.map(m => ({ cells: [clean(m.quote), clean(m.text)] })));
  }
  const hls = marks.filter(m => m.type === 'highlight');
  if (hls.length) {
    heading('Highlighted', hls.length);
    hls.forEach(m => { ensure(16); doc.font('body').fontSize(9).fillColor(INK).text(`•  ${clean(m.quote)}`, 44, doc.y, { width: W - 4 }); doc.y += 2; });
  }
  if (clean(data.notes)) {
    heading('My notes');
    const t = String(data.notes).trim();
    doc.font('body').fontSize(9.5);
    const h = doc.heightOfString(t, { width: W - 20 }) + 16;
    ensure(Math.min(h, 200));
    if (h < doc.page.height - doc.y - 60) { doc.roundedRect(40, doc.y, W, h, 6).fill('#fffbeb'); doc.fillColor(INK).text(t, 50, doc.y + 8, { width: W - 20 }); doc.y += 8; }
    else doc.fillColor(INK).text(t, 40, doc.y, { width: W });
  }

  const blocks = Array.isArray(data.doc) ? data.doc.filter(b => b && Array.isArray(b.segs)) : [];
  if (blocks.length) {
    doc.addPage();
    doc.font('bold').fontSize(12).fillColor(ACCENT).text('The text with my notes', 40, doc.y);
    doc.font('body').fontSize(7.5).fillColor(MUTED).text('Translations are printed above the words · coloured underline = keyword ↔ paraphrase (K1, K2…) · crossed out = distractor · yellow = highlight · blue = my answers', { width: W });
    doc.moveTo(40, doc.y + 3).lineTo(40 + W, doc.y + 3).lineWidth(0.6).strokeColor(LINE).stroke();
    doc.y += 10;
    drawMarkedText(doc, blocks, W, ensure);
  }
  if (!keywords.length && !marks.length && !clean(data.notes) && !blocks.length && !review.length) {
    doc.moveDown(1).font('body').fontSize(10).fillColor(MUTED).text('No notes yet — add translations, synonym pairs or notes in the Analysis Studio, then download again.', 40, doc.y, { width: W });
  }

  // ---- footer on every page ----
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;           // writing in the margin must not add a page
    const y = doc.page.height - 32;
    doc.moveTo(40, y - 6).lineTo(40 + W, y - 6).lineWidth(0.4).strokeColor(LINE).stroke();
    doc.font('body').fontSize(7.5).fillColor(MUTED)
      .text(`${title}`, 40, y, { width: W - 60, lineBreak: false, height: 10, ellipsis: true })
      .text(`${i + 1} / ${range.count}`, 40 + W - 60, y, { width: 60, align: 'right', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
  doc.end();
  return done;
}

module.exports = { buildAnalysisPdf };
