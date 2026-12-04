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
  if (data.result && data.result.total) meta.push(`score: ${data.result.correct}/${data.result.total}`);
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
  if (!keywords.length && !marks.length && !clean(data.notes)) {
    doc.moveDown(1).font('body').fontSize(10).fillColor(MUTED).text('No notes yet — add translations, synonym pairs or notes in the analysis studio, then download again.', { width: W });
  }

  doc.end();
  return done;
}

module.exports = { buildAnalysisPdf };
