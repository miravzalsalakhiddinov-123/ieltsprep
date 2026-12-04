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

function buildAnalysisPdf({ title, subtitle, student, data }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, compress: true, info: { Title: title, Author: student || 'IELTS Prep' } });
  doc.registerFont('body', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const W = doc.page.width - 80;
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const ensure = h => { if (doc.y + h > doc.page.height - 50) doc.addPage(); };
  const heading = (text, count) => {
    ensure(40);
    doc.moveDown(0.6);
    doc.font('bold').fontSize(12).fillColor(ACCENT).text(text + (count != null ? `  (${count})` : ''), 40, doc.y);
    doc.moveTo(40, doc.y + 2).lineTo(40 + W, doc.y + 2).lineWidth(0.6).strokeColor(LINE).stroke();
    doc.moveDown(0.5);
  };

  // ---- header ----
  doc.font('bold').fontSize(17).fillColor('#1c1b19').text(title, { width: W });
  if (subtitle) doc.font('body').fontSize(10).fillColor(MUTED).text(subtitle, { width: W });
  const meta = [student, new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })];
  if (data.seconds) meta.push(`time spent: ${fmtTime(data.seconds)}`);
  if (data.attempt && data.attempt.total) meta.push(`test score: ${data.attempt.correct}/${data.attempt.total}`);
  if (data.result && data.result.total) meta.push(`${data.attempt ? 'studio check' : 'score'}: ${data.result.correct}/${data.result.total}`);
  doc.font('body').fontSize(9).fillColor(MUTED).text(meta.filter(Boolean).join('  ·  '), { width: W });

  const marks = Array.isArray(data.marks) ? data.marks : [];
  const keywords = (Array.isArray(data.keywords) ? data.keywords : []).filter(k => clean(k.question) || clean(k.passage) || clean(k.translation) || clean(k.note));

  // ---- keyword table ----
  if (keywords.length) {
    heading('Keyword table — synonyms & paraphrasing', keywords.length);
    const cols = [
      { key: 'n', label: '#', w: 30 },
      { key: 'question', label: 'Question / keyword', w: (W - 30) * 0.27 },
      { key: 'passage', label: 'In the text (synonym / paraphrase)', w: (W - 30) * 0.31 },
      { key: 'translation', label: 'Translation', w: (W - 30) * 0.2 },
      { key: 'note', label: 'Note', w: (W - 30) * 0.22 }
    ];
    const pad = 4;
    const drawRow = (cells, opts = {}) => {
      doc.font(opts.bold ? 'bold' : 'body').fontSize(opts.size || 9);
      const h = Math.max(...cols.map((c, i) => doc.heightOfString(cells[i] || ' ', { width: c.w - pad * 2 }))) + pad * 2;
      ensure(h + 2);
      const y = doc.y;
      if (opts.fill) doc.rect(40, y, W, h).fill(opts.fill);
      let x = 40;
      cols.forEach((c, i) => {
        doc.fillColor(opts.color || '#1c1b19').font(opts.bold ? 'bold' : 'body').fontSize(opts.size || 9)
          .text(cells[i] || '', x + pad, y + pad, { width: c.w - pad * 2 });
        x += c.w;
      });
      doc.moveTo(40, y + h).lineTo(40 + W, y + h).lineWidth(0.4).strokeColor(LINE).stroke();
      doc.x = 40; doc.y = y + h;
    };
    drawRow(cols.map(c => c.label), { bold: true, fill: SOFT, color: ACCENT, size: 8.5 });
    keywords.forEach((k, i) => drawRow([k.q ? `Q${k.q}` : '–', clean(k.question), clean(k.passage), clean(k.translation), clean(k.note)]));
  }

  const list = (label, items, fmt) => {
    if (!items.length) return;
    heading(label, items.length);
    items.forEach(m => {
      const [a, b] = fmt(m);
      ensure(24);
      doc.font('bold').fontSize(9.5).fillColor('#1c1b19').text(a, 40, doc.y, { width: W, continued: !!b });
      if (b) doc.font('body').fillColor(MUTED).text(`  —  ${b}`);
      doc.moveDown(0.25);
    });
  };
  list('Translations', marks.filter(m => m.type === 'translation'), m => [clean(m.quote), clean(m.text)]);
  list('Distractors — why these options are wrong', marks.filter(m => m.type === 'distractor'), m => [clean(m.quote), clean(m.text) || 'eliminated']);
  list('Notes', marks.filter(m => m.type === 'note'), m => [clean(m.quote), clean(m.text)]);
  list('Highlighted', marks.filter(m => m.type === 'highlight'), m => [clean(m.quote), '']);

  if (clean(data.notes)) {
    heading('My notes');
    doc.font('body').fontSize(9.5).fillColor('#1c1b19').text(String(data.notes).trim(), { width: W });
  }
  const blocks = Array.isArray(data.doc) ? data.doc.filter(b => b && Array.isArray(b.segs)) : [];
  if (blocks.length) {
    doc.addPage();
    doc.font('bold').fontSize(12).fillColor(ACCENT).text('The text with my notes', 40, doc.y);
    doc.font('body').fontSize(7.5).fillColor(MUTED).text('Translations are printed above the words · coloured underline = keyword ↔ paraphrase (K1, K2…) · crossed out = distractor · yellow = highlight · [blue] = my answers', { width: W });
    doc.moveTo(40, doc.y + 3).lineTo(40 + W, doc.y + 3).lineWidth(0.6).strokeColor(LINE).stroke();
    doc.y += 10;
    drawMarkedText(doc, blocks, W, ensure);
  }
  if (!keywords.length && !marks.length && !clean(data.notes) && !blocks.length) {
    doc.moveDown(1).font('body').fontSize(10).fillColor(MUTED).text('No notes yet — add translations, synonym pairs or notes in the analysis studio, then download again.', { width: W });
  }

  doc.end();
  return done;
}

module.exports = { buildAnalysisPdf };
