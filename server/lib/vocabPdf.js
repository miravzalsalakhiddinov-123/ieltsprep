// lib/vocabPdf.js — a word list as a tidy A4 PDF: a summary header, the
// words in a clear table (word · translation · own example) and a self-test
// page (English only, translations to write in). Used for finished tests of
// the vocabulary book and for students' own flashcard decks.
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const BOLD = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
const ACCENT = '#5651c9', MUTED = '#6b6b78', LINE = '#e3e3ea', TEXT = '#1c1b19', SOFT = '#f3f2fb';

// rows: [{ n, en, tr, example }]
function buildWordListPdf({ title, kicker, student, langLabel, rows, completedAt, selfTest = true, extra }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: 40, bottom: 44, left: 40, right: 40 }, info: { Title: title, Author: student || 'IELTS Prep' } });
    doc.registerFont('body', FONT);
    doc.registerFont('bold', BOLD);
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 80;
    const X = 40;

    // ---- header band ----
    doc.rect(0, 0, doc.page.width, 84).fill(ACCENT);
    doc.font('bold').fontSize(8).fillColor('#c7c5f3').text((kicker || 'VOCABULARY').toUpperCase(), X, 20, { characterSpacing: 1.2 });
    doc.font('bold').fontSize(17).fillColor('#ffffff').text(title, X, 32, { width: W });
    const meta = [student, completedAt ? `finished ${new Date(completedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join('  ·  ');
    doc.font('body').fontSize(9).fillColor('#e0dffa').text(meta, X, doc.y + 2, { width: W });

    // ---- stat cards ----
    const withEx = rows.filter(r => r.example).length;
    const stats = [[String(rows.length), 'words'], [String(withEx), 'with my examples'], extra || [(langLabel || '—').replace(/\s*translations?$/i, ''), 'translations']];
    const y0 = 100, cw = (W - 16) / 3;
    stats.forEach(([v, l], i) => {
      const x = X + i * (cw + 8);
      doc.roundedRect(x, y0, cw, 40, 6).lineWidth(0.6).fillAndStroke('#ffffff', LINE);
      doc.font('bold').fontSize(13).fillColor(TEXT).text(v, x, y0 + 7, { width: cw, align: 'center', lineBreak: false });
      doc.font('body').fontSize(7.5).fillColor(MUTED).text(l, x, y0 + 25, { width: cw, align: 'center', lineBreak: false });
    });
    doc.y = y0 + 54;

    // ---- the word table ----
    const cols = [{ w: 26, h: '#' }, { w: 150, h: 'Word / phrase' }, { w: 140, h: 'Translation' }, { w: W - 26 - 150 - 140, h: 'My example' }];
    const pad = 4.5;
    function header() {
      const y = doc.y;
      doc.rect(X, y, W, 18).fill(SOFT);
      doc.font('bold').fontSize(8).fillColor(ACCENT);
      let x = X;
      cols.forEach(c => { doc.text(c.h, x + pad, y + 5, { width: c.w - pad * 2, lineBreak: false }); x += c.w; });
      doc.y = y + 18;
    }
    header();
    rows.forEach((r, idx) => {
      const cells = [String(r.n), r.en, r.tr, r.example || '—'];
      const fonts = [['body', 8.3, MUTED], ['bold', 9.3, TEXT], ['body', 9, '#3f3f46'], ['body', 9, r.example ? TEXT : MUTED]];
      const h = Math.max(...cells.map((c, i) => { doc.font(fonts[i][0]).fontSize(fonts[i][1]); return doc.heightOfString(c, { width: cols[i].w - pad * 2 }); })) + pad * 2;
      if (doc.y + h > doc.page.height - 50) { doc.addPage(); doc.y = 40; header(); }
      const y = doc.y;
      if (idx % 2) doc.rect(X, y, W, h).fill('#fafafc');
      let x = X;
      cells.forEach((c, i) => {
        doc.font(fonts[i][0]).fontSize(fonts[i][1]).fillColor(fonts[i][2]).text(c, x + pad, y + pad, { width: cols[i].w - pad * 2 });
        x += cols[i].w;
      });
      doc.moveTo(X, y + h).lineTo(X + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + h;
    });

    // ---- self-test: every word, in a shuffled order, over as many pages as needed ----
    if (selfTest && rows.length >= 3) {
      const mixed = [...rows];
      for (let k = mixed.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [mixed[k], mixed[j]] = [mixed[j], mixed[k]]; }
      const colW = (W - 20) / 2;
      const lineH = 21;
      const startPage = () => {
        doc.addPage();
        doc.font('bold').fontSize(13).fillColor(ACCENT).text('Self-test', X, 40);
        doc.font('body').fontSize(8.5).fillColor(MUTED).text('The words are mixed up. Write the translation next to each one without looking, then check with the table (the grey number is the word’s number there). Circle the ones you missed and revise them with flashcards.', X, doc.y + 2, { width: W });
        return doc.y + 10;
      };
      let top = startPage();
      let perCol = Math.floor((doc.page.height - 56 - top) / lineH);
      let k = 0;
      while (k < mixed.length) {
        for (let col = 0; col < 2 && k < mixed.length; col++) {
          for (let row = 0; row < perCol && k < mixed.length; row++, k++) {
            const r = mixed[k];
            const x = X + col * (colW + 20);
            const y = top + row * lineH;
            doc.font('body').fontSize(7.5).fillColor('#a1a1aa').text(String(r.n), x, y + 4.5, { width: 22, lineBreak: false });
            const ww = colW * 0.6 - 26;
            doc.font('bold');
            let fs = 9.2;                                   // shrink long phrases to fit instead of cutting them
            while (fs > 6.8 && doc.fontSize(fs).widthOfString(r.en) > ww) fs -= 0.4;
            doc.fontSize(fs).fillColor(TEXT).text(r.en, x + 22, y + 3 + (9.2 - fs) / 2, { width: ww, lineBreak: false, height: 12, ellipsis: true });
            doc.moveTo(x + colW * 0.6, y + 15).lineTo(x + colW, y + 15).lineWidth(0.5).strokeColor('#c9c9d3').stroke();
          }
        }
        if (k < mixed.length) { top = startPage(); perCol = Math.floor((doc.page.height - 56 - top) / lineH); }
      }
    }

    // ---- footer ----
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;   // the footer sits in the margin — don't start a new page
      const y = doc.page.height - 30;
      doc.moveTo(X, y - 6).lineTo(X + W, y - 6).lineWidth(0.4).strokeColor(LINE).stroke();
      doc.font('body').fontSize(7.5).fillColor(MUTED)
        .text(`${title}${student ? ` · ${student}` : ''}`, X, y, { width: W - 60, lineBreak: false, height: 10, ellipsis: true })
        .text(`${i + 1} / ${range.count}`, X + W - 60, y, { width: 60, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}

// The vocabulary book: one finished test.
function buildVocabPdf({ bookTitle, testN, student, langLabel, rows, completedAt }) {
  return buildWordListPdf({ title: `${bookTitle} — Test ${testN}`, kicker: 'Vocabulary book', student, langLabel, rows, completedAt });
}

module.exports = { buildVocabPdf, buildWordListPdf };
