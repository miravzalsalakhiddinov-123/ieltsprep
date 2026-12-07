// lib/vocabPdf.js — one finished vocabulary test as a compact A4 PDF:
// number · word · translation · the student's own example sentence.
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const BOLD = path.join(__dirname, '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
const ACCENT = '#5651c9', MUTED = '#6b6b78', LINE = '#e3e3ea', TEXT = '#1c1b19';

function buildVocabPdf({ bookTitle, testN, student, langLabel, rows, completedAt }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', bufferPages: true, margins: { top: 40, bottom: 40, left: 40, right: 40 }, info: { Title: `${bookTitle} — Test ${testN}`, Author: student } });
    doc.registerFont('body', FONT);
    doc.registerFont('bold', BOLD);
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 80;
    const X = 40;

    doc.font('bold').fontSize(16).fillColor(TEXT).text(`${bookTitle} — Test ${testN}`, X, 40);
    const meta = [student, `${rows.length} words`, langLabel, completedAt ? `finished ${new Date(completedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : null].filter(Boolean).join('  ·  ');
    doc.font('body').fontSize(9).fillColor(MUTED).text(meta, { width: W });
    doc.moveTo(X, doc.y + 6).lineTo(X + W, doc.y + 6).lineWidth(1).strokeColor(ACCENT).stroke();
    doc.y += 14;

    const cols = [{ w: 24, key: 'n' }, { w: 160, key: 'word' }, { w: W - 24 - 160, key: 'example' }];
    const pad = 4;
    function header() {
      const y = doc.y;
      doc.rect(X, y, W, 17).fill('#f1f0fb');
      doc.font('bold').fontSize(8).fillColor(ACCENT);
      let x = X;
      ['#', 'Word · translation', 'My example'].forEach((h, i) => { doc.text(h, x + pad, y + 4.5, { width: cols[i].w - pad * 2, lineBreak: false }); x += cols[i].w; });
      doc.y = y + 17;
    }
    header();
    rows.forEach((r, idx) => {
      doc.font('bold').fontSize(9.2);
      const hWord = doc.heightOfString(r.en, { width: cols[1].w - pad * 2 });
      doc.font('body').fontSize(8.2);
      const hTr = doc.heightOfString(r.tr, { width: cols[1].w - pad * 2 });
      doc.font('body').fontSize(9.2);
      const hEx = doc.heightOfString(r.example || '—', { width: cols[2].w - pad * 2 });
      const h = Math.max(hWord + hTr + 2, hEx) + pad * 2;
      if (doc.y + h > doc.page.height - 44) { doc.addPage(); doc.y = 40; header(); }
      const y = doc.y;
      if (idx % 2) doc.rect(X, y, W, h).fill('#fafafc');
      doc.font('body').fontSize(8.5).fillColor(MUTED).text(String(r.n), X + pad, y + pad, { width: cols[0].w - pad * 2 });
      doc.font('bold').fontSize(9.2).fillColor(TEXT).text(r.en, X + cols[0].w + pad, y + pad, { width: cols[1].w - pad * 2 });
      doc.font('body').fontSize(8.2).fillColor(MUTED).text(r.tr, X + cols[0].w + pad, y + pad + hWord + 2, { width: cols[1].w - pad * 2 });
      doc.font('body').fontSize(9.2).fillColor(TEXT).text(r.example || '—', X + cols[0].w + cols[1].w + pad, y + pad, { width: cols[2].w - pad * 2 });
      doc.moveTo(X, y + h).lineTo(X + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + h;
    });
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;   // the footer sits in the margin — don't start a new page
      doc.font('body').fontSize(7.5).fillColor(MUTED).text(`${bookTitle} · Test ${testN} · ${student} · page ${i + 1}/${range.count}`, X, doc.page.height - 30, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

module.exports = { buildVocabPdf };
