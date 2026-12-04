// Analysis kit — injected (as source text) into the test iframe by the
// Analysis Studio. It never changes the test file's own logic: it only
// wraps selected words in <mark> elements and reports selections back to
// the parent page with postMessage.
//
// Marks are stored as text-quote anchors (quote + a little text before and
// after), so they find their way back onto the same words the next time the
// test is opened, even if the file's layout changes slightly.
//
// IMPORTANT: analysisKit() is stringified with .toString() and runs inside
// the iframe, so it must not reference anything outside its own body.

export function analysisKit() {
  if (window.__anKit) return;
  window.__anKit = true;
  var doc = document;
  var css = [
    'mark.an-m{color:inherit;border-radius:2px;padding:0;scroll-margin:120px}',
    'mark.an-hl{background:rgba(250,204,21,.45)}',
    'mark.an-tr{background:rgba(86,81,201,.10);border-bottom:1.5px dotted #5651c9;position:relative}',
    'mark.an-tr[data-tr]::before{content:attr(data-tr);position:absolute;left:0;bottom:calc(100% - 1px);font:600 10.5px/1.15 system-ui,-apple-system,"Segoe UI",sans-serif;color:#4338ca;white-space:nowrap;background:rgba(255,255,255,.92);padding:0 3px;border-radius:3px;pointer-events:none;letter-spacing:0}',
    'mark.an-pair{background:color-mix(in srgb,var(--an-c,#5651c9) 20%,transparent);border-bottom:2px solid var(--an-c,#5651c9)}',
    'mark.an-m[data-tag]::after{content:attr(data-tag);font:700 9px/1 system-ui,sans-serif;vertical-align:super;color:var(--an-c,#5651c9);margin-left:1px}',
    'mark.an-dis{background:rgba(220,38,38,.07);text-decoration:line-through;text-decoration-color:#dc2626;text-decoration-thickness:2px}',
    'mark.an-note{background:rgba(14,165,233,.12);border-bottom:2px dotted #0284c7}',
    'mark.an-flash{outline:2px solid #5651c9;outline-offset:2px;transition:outline-color .6s}',
    'mark.an-m{cursor:pointer}'
  ].join('\n');
  var st = doc.createElement('style');
  st.className = 'an-ui';
  st.textContent = css;
  (doc.head || doc.documentElement).appendChild(st);

  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1, AUDIO: 1, VIDEO: 1, BUTTON: 1 };
  function post(msg) { msg.source = 'ielts-analysis'; window.parent.postMessage(msg, '*'); }

  function textIndex() {
    var full = '', map = [];
    var w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        for (var p = n.parentNode; p && p !== doc.body; p = p.parentNode) {
          if (SKIP[p.nodeName]) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = w.nextNode())) { map.push({ node: n, start: full.length }); full += n.nodeValue; }
    return { full: full, map: map };
  }

  function rangeOffsets(idx, range) {
    var s = -1, e = -1;
    for (var i = 0; i < idx.map.length; i++) {
      var m = idx.map[i], node = m.node;
      var intersects = false;
      try { intersects = range.intersectsNode(node); } catch (x) {}
      if (!intersects) continue;
      var ls = node === range.startContainer ? range.startOffset : 0;
      var le = node === range.endContainer ? range.endOffset : node.nodeValue.length;
      if (s < 0) s = m.start + ls;
      e = m.start + le;
    }
    return s < 0 || e <= s ? null : { s: s, e: e };
  }

  // Which question does a selection belong to? The smallest ancestor that
  // contains an answer box decides; no box nearby means "the passage".
  function questionOf(node) {
    for (var p = node.nodeType === 1 ? node : node.parentNode; p && p !== doc.body; p = p.parentNode) {
      if (!p.querySelectorAll) continue;
      var boxes = p.querySelectorAll('input[id^="q"], select[id^="q"], input[name^="q"], [id^="slot"]');
      if (!boxes.length) continue;
      if (boxes.length > 6) return null;
      var b = boxes[0], raw = b.id || b.name || '';
      var m = raw.match(/(\d+)/);
      return m ? parseInt(m[1], 10) : null;
    }
    return null;
  }

  function locate(full, mk) {
    if (!mk.quote) return null;
    var best = null, bestScore = -1, from = 0, guard = 0;
    while (guard++ < 500) {
      var i = full.indexOf(mk.quote, from);
      if (i < 0) break;
      var score = 0, pre = mk.prefix || '', suf = mk.suffix || '';
      var before = full.slice(Math.max(0, i - pre.length), i);
      for (var a = 1; a <= Math.min(pre.length, before.length) && pre[pre.length - a] === before[before.length - a]; a++) score++;
      var after = full.slice(i + mk.quote.length, i + mk.quote.length + suf.length);
      for (var b = 0; b < Math.min(suf.length, after.length) && suf[b] === after[b]; b++) score++;
      if (score > bestScore) { bestScore = score; best = i; }
      from = i + 1;
    }
    return best == null ? null : { s: best, e: best + mk.quote.length };
  }

  function blockOf(el) {
    for (var p = el.parentNode; p && p !== doc.body; p = p.parentNode) {
      var d = (p.ownerDocument.defaultView || window).getComputedStyle(p).display;
      if (d && d !== 'inline' && d !== 'contents') return p;
    }
    return null;
  }

  function wrap(idx, s, e, mk) {
    var segs = [];
    for (var i = 0; i < idx.map.length; i++) {
      var m = idx.map[i], ns = m.start, ne = m.start + m.node.nodeValue.length;
      if (ne <= s || ns >= e) continue;
      segs.push({ node: m.node, a: Math.max(s, ns) - ns, b: Math.min(e, ne) - ns });
    }
    var made = [];
    for (var k = segs.length - 1; k >= 0; k--) {
      var g = segs[k], node = g.node;
      if (!node.nodeValue.slice(g.a, g.b).trim()) continue;
      if (g.b < node.nodeValue.length) node.splitText(g.b);
      var mid = g.a > 0 ? node.splitText(g.a) : node;
      var el = doc.createElement('mark');
      el.className = 'an-m an-' + ({ translation: 'tr', distractor: 'dis', highlight: 'hl' }[mk.type] || mk.type);
      el.setAttribute('data-an', mk.id);
      if (mk.color) el.style.setProperty('--an-c', mk.color);
      if (mk.title) el.title = mk.title;
      mid.parentNode.insertBefore(el, mid);
      el.appendChild(mid);
      made.unshift(el);
    }
    if (!made.length) return false;
    if (mk.label) {
      made[0].setAttribute('data-tr', mk.label);
      var blk = blockOf(made[0]);
      if (blk && !blk.hasAttribute('data-an-lh')) {
        blk.setAttribute('data-an-lh', blk.style.lineHeight || '');
        blk.style.lineHeight = '2.3';
      }
    }
    if (mk.tag) made[made.length - 1].setAttribute('data-tag', mk.tag);
    return true;
  }

  function clearAll() {
    var marks = doc.querySelectorAll('mark.an-m');
    for (var i = 0; i < marks.length; i++) {
      var el = marks[i], parent = el.parentNode;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      parent.normalize();
    }
    var blks = doc.querySelectorAll('[data-an-lh]');
    for (var j = 0; j < blks.length; j++) {
      blks[j].style.lineHeight = blks[j].getAttribute('data-an-lh');
      blks[j].removeAttribute('data-an-lh');
    }
  }

  function render(marks) {
    clearAll();
    var missing = [];
    (marks || []).forEach(function (mk) {
      var idx = textIndex();
      var at = locate(idx.full, mk);
      if (!at || !wrap(idx, at.s, at.e, mk)) missing.push(mk.id);
    });
    post({ kind: 'rendered', missing: missing });
  }

  // ---- selection → parent ----
  var selTimer = null;
  function reportSelection() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { post({ kind: 'sel-clear' }); return; }
    var range = sel.getRangeAt(0);
    var text = sel.toString();
    if (!text.trim()) { post({ kind: 'sel-clear' }); return; }
    var idx = textIndex();
    var off = rangeOffsets(idx, range);
    if (!off) { post({ kind: 'sel-clear' }); return; }
    var s = off.s, e = off.e;
    while (s < e && /\s/.test(idx.full[s])) s++;
    while (e > s && /\s/.test(idx.full[e - 1])) e--;
    var quote = idx.full.slice(s, e);
    if (!quote) { post({ kind: 'sel-clear' }); return; }
    var r = range.getBoundingClientRect();
    var q = questionOf(range.startContainer);
    post({
      kind: 'sel', quote: quote.slice(0, 400), tooLong: quote.length > 400,
      prefix: idx.full.slice(Math.max(0, s - 40), s), suffix: idx.full.slice(e, e + 40),
      q: q, side: q == null ? 'p' : 'q',
      rect: { left: r.left, top: r.top, bottom: r.bottom, width: r.width }
    });
  }
  function soon() { clearTimeout(selTimer); selTimer = setTimeout(reportSelection, 30); }
  doc.addEventListener('mouseup', soon, true);
  doc.addEventListener('keyup', function (ev) { if (ev.shiftKey || ev.key === 'Shift') soon(); }, true);
  doc.addEventListener('touchend', function () { setTimeout(soon, 250); }, true);
  doc.addEventListener('selectionchange', function () {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed) post({ kind: 'sel-clear' });
  });
  doc.addEventListener('scroll', function () { post({ kind: 'scroll' }); }, true);
  doc.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('mark.an-m') : null;
    if (!t) return;
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    var r = t.getBoundingClientRect();
    post({ kind: 'mark', id: t.getAttribute('data-an'), rect: { left: r.left, top: r.top, bottom: r.bottom, width: r.width } });
  }, true);

  // ---- answers (restore) ----
  function setAnswer(q, val) {
    if (val === null || val === undefined || val === '') return;
    if (typeof window.__ttSetAnswer === 'function') { window.__ttSetAnswer(q, val); return; }
    var el = doc.getElementById('q' + q);
    if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT')) { el.value = val; return; }
    var radios = doc.querySelectorAll('input[name="q' + q + '"]');
    if (radios.length) { for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === val; return; }
    var slot = doc.getElementById('slot' + q);
    if (slot) { slot.textContent = val; slot.classList.add('filled'); slot.dataset.usedChip = val; }
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.source !== 'ielts-analysis-parent') return;
    if (d.cmd === 'render') render(d.marks);
    else if (d.cmd === 'clear-sel') { try { window.getSelection().removeAllRanges(); } catch (x) {} }
    else if (d.cmd === 'focus') {
      var el = doc.querySelector('mark.an-m[data-an="' + d.id + '"]');
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('an-flash');
        setTimeout(function () { el.classList.remove('an-flash'); }, 1400);
      }
    } else if (d.cmd === 'answers') {
      var a = d.answers || {};
      Object.keys(a).forEach(function (q) { setAnswer(q, a[q]); });
      if (typeof window.updateAllCounts === 'function') try { window.updateAllCounts(); } catch (x) {}
      if (typeof window.refreshQNav === 'function') try { window.refreshQNav(); } catch (x) {}
    }
  });
  post({ kind: 'ready' });
}
