// Saves the text a student highlighted inside a test file, and puts those
// highlights back when they review the attempt.
//
// Test files do their own highlighting (usually <mark class="user-hl">, but
// files differ), so we read the result from the DOM instead of hooking each
// file. A highlight is stored as: the paragraph it is in (identified by the
// start of that paragraph's text), its character offset in that paragraph and
// the highlighted text itself. Restoring finds the same paragraph again and
// wraps the same text, falling back to searching for the text if the
// paragraph changed.

const HL_SEL = 'mark, .user-hl, .highlight, .highlighted, .hl, [data-highlight], [data-hl]';
const SKIP_SEL = 'script, style, button, select, textarea, input, .drop, .dd-opt, .chip, .an-res-key, .an-m-tag, .an-badge';
const BLOCK_SEL = 'p, li, td, th, h1, h2, h3, h4, h5, h6, dd, dt, blockquote, figcaption, label';
const MAX_HL = 400;

// Call once when the test loads, before the student can highlight anything:
// tags highlight-looking elements that are part of the file itself.
export function tagOriginalHighlights(doc) {
  try { doc.querySelectorAll(HL_SEL).forEach(el => el.setAttribute('data-orig-hl', '1')); } catch { /* ignore */ }
}

function isUserHighlight(el) {
  if (el.hasAttribute('data-orig-hl')) return false;
  if (el.closest(SKIP_SEL)) return false;
  if (/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return false;
  if (el.querySelector('button, input, select, textarea, p, div, li, table')) return false;
  if (el.parentElement && el.parentElement.closest(HL_SEL) && !el.parentElement.closest('[data-orig-hl]')) return false; // nested: outer one counts
  return !!(el.textContent || '').trim();
}

function blockOf(el, win) {
  let b = el.parentElement;
  while (b && b !== el.ownerDocument.body) {
    if (b.matches(BLOCK_SEL)) return b;
    const d = win.getComputedStyle(b).display;
    if (d && !/^inline/.test(d) && d !== 'contents') return b;
    b = b.parentElement;
  }
  return el.ownerDocument.body;
}

// Text nodes of `root` that count as reading text, with their start offsets.
function textNodes(root) {
  const doc = root.ownerDocument;
  const out = [];
  let pos = 0;
  const w = doc.createTreeWalker(root, 4 /* SHOW_TEXT */, {
    acceptNode: n => (n.parentElement && n.parentElement.closest(SKIP_SEL) ? 2 : 1)
  });
  let n;
  while ((n = w.nextNode())) { out.push([n, pos]); pos += n.nodeValue.length; }
  return { nodes: out, text: out.map(([t]) => t.nodeValue).join('') };
}

const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const sigOf = text => norm(text).slice(0, 80);

export function captureHighlights(doc) {
  const win = doc.defaultView;
  const els = Array.from(doc.querySelectorAll(HL_SEL)).filter(isUserHighlight).slice(0, MAX_HL);
  const blockIdx = new Map();
  const out = [];
  for (const el of els) {
    const block = blockOf(el, win);
    const { nodes, text } = textNodes(block);
    // offset of the highlight's first text node inside the block
    const first = doc.createTreeWalker(el, 4).nextNode();
    const hit = nodes.find(([t]) => t === first);
    const htext = textNodes(el).text;
    if (!hit || !htext.trim()) continue;
    const sig = sigOf(text);
    if (!blockIdx.has(block)) {
      // which of the paragraphs with this same tag + opening text it is
      const same = block.tagName === 'BODY' ? [block]
        : Array.from(doc.getElementsByTagName(block.tagName)).filter(x => sigOf(textNodes(x).text) === sig);
      blockIdx.set(block, Math.max(0, same.indexOf(block)));
    }
    out.push({ tag: block.tagName, sig, si: blockIdx.get(block), off: hit[1], text: htext.slice(0, 2000) });
  }
  return out;
}

function findBlock(doc, h) {
  if (h.tag === 'BODY') return doc.body;
  const same = Array.from(doc.getElementsByTagName(h.tag)).filter(b => sigOf(textNodes(b).text) === h.sig);
  return same[h.si] || same[0] || null;
}

function wrapSpan(doc, root, start, end, style) {
  const { nodes } = textNodes(root);
  const marks = [];
  for (const [node, pos] of nodes) {
    const s = Math.max(start, pos), e = Math.min(end, pos + node.nodeValue.length);
    if (s >= e) continue;
    if (!node.nodeValue.slice(s - pos, e - pos).trim()) continue;
    const r = doc.createRange();
    r.setStart(node, s - pos); r.setEnd(node, e - pos);
    const m = doc.createElement('mark');
    m.className = 'user-hl an-saved-hl';
    if (style) m.setAttribute('style', style);
    try { r.surroundContents(m); } catch { m.appendChild(r.extractContents()); r.insertNode(m); }
    marks.push(m);
  }
  return marks;
}

// Puts saved highlights back. Returns how many were restored.
export function restoreHighlights(doc, list) {
  if (!doc || !Array.isArray(list) || !list.length) return 0;
  doc.querySelectorAll('mark.an-saved-hl').forEach(m => { const p = m.parentNode; while (m.firstChild) p.insertBefore(m.firstChild, m); p.removeChild(m); p.normalize(); });
  // The file's own highlight colour when it has one, yellow otherwise.
  let style = '';
  try {
    const probe = doc.createElement('mark'); probe.className = 'user-hl'; doc.body.appendChild(probe);
    const bg = doc.defaultView.getComputedStyle(probe).backgroundColor;
    probe.remove();
    if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') style = 'background:#fde68a;color:inherit';
  } catch { style = 'background:#fde68a;color:inherit'; }

  let done = 0;
  for (const h of list.slice(0, MAX_HL)) {
    if (!h || !h.text) continue;
    let root = findBlock(doc, h);
    let start = -1;
    if (root) {
      const { text } = textNodes(root);
      if (text.substr(h.off, h.text.length) === h.text) start = h.off;
      else {
        // nearest occurrence of the same text in that paragraph
        let best = -1, i = text.indexOf(h.text);
        while (i >= 0) { if (best < 0 || Math.abs(i - h.off) < Math.abs(best - h.off)) best = i; i = text.indexOf(h.text, i + 1); }
        start = best;
      }
    }
    if (start < 0 && h.text.trim().length >= 4) {
      root = doc.body;
      start = textNodes(root).text.indexOf(h.text);
    }
    if (start < 0) continue;
    if (wrapSpan(doc, root, start, start + h.text.length, style).length) done++;
  }
  return done;
}
