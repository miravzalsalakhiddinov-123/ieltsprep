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


  // ---- snapshot of the whole text with marks, for the PDF ----
  var BLOCK_SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, BUTTON: 1, AUDIO: 1, VIDEO: 1, svg: 1, SVG: 1, OPTION: 1, TEMPLATE: 1, HEAD: 1 };
  var SHORT = { translation: 'tr', distractor: 'dis', highlight: 'hl', pair: 'pair', note: 'note', tr: 'tr', dis: 'dis', hl: 'hl' };
  function markInfo(node) {
    var out = { s: [], l: null, g: null, c: null };
    for (var p = node.parentNode; p && p !== doc.body; p = p.parentNode) {
      if (p.nodeName !== 'MARK' || !p.classList || !p.classList.contains('an-m')) continue;
      for (var i = 0; i < p.classList.length; i++) {
        var k = p.classList[i].slice(3);
        if (p.classList[i].indexOf('an-') === 0 && k !== 'm' && k !== 'flash' && out.s.indexOf(SHORT[k] || k) < 0) out.s.push(SHORT[k] || k);
      }
      var c = p.style.getPropertyValue('--an-c');
      if (c && !out.c) out.c = c.trim();
      if (p.title && out.s.indexOf('note') >= 0 && !out.n) out.n = p.title;
      var firstText = null, lastText = null;
      var tw = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      var t; while ((t = tw.nextNode())) { if (!firstText) firstText = t; lastText = t; }
      if (p.hasAttribute('data-tr') && firstText === node && !out.l) out.l = p.getAttribute('data-tr');
      if (p.hasAttribute('data-tag') && lastText === node && !out.g) out.g = p.getAttribute('data-tag');
    }
    return out;
  }
  function headingLike(el) {
    if (!el) return false;
    if (/^H[1-4]$/.test(el.nodeName)) return true;
    var cs = window.getComputedStyle(el);
    return (parseInt(cs.fontWeight, 10) >= 600 && parseFloat(cs.fontSize) >= 17);
  }
  function snapshot() {
    var blocks = [], curBlk = undefined, cur = null, total = 0;
    function push(seg, blk) {
      if (total > 90000) return;
      if (blk !== curBlk || !cur) {
        curBlk = blk;
        cur = { h: headingLike(blk) ? 1 : 0, segs: [] };
        blocks.push(cur);
      }
      var last = cur.segs[cur.segs.length - 1];
      if (last && !seg.l && !last.g && !seg.a && !last.a && (last.s || '') === (seg.s || '') && (last.c || '') === (seg.c || '') && !seg.n && !last.n) last.t += seg.t;
      else cur.segs.push(seg);
      total += seg.t.length;
    }
    var w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (n.nodeType === 1 && (BLOCK_SKIP[n.nodeName] || n.classList.contains('an-ui'))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) {
        var tag = n.nodeName;
        if (tag === 'INPUT') {
          var type = (n.type || 'text').toLowerCase();
          if ((type === 'radio' || type === 'checkbox')) { if (n.checked) push({ t: ' [✓] ', a: 1 }, blockOf(n) || doc.body); }
          else if (['text', 'search', ''].indexOf(type) >= 0) push({ t: n.value ? ' [' + n.value + '] ' : ' [____] ', a: 1 }, blockOf(n) || doc.body);
        } else if (tag === 'SELECT') {
          push({ t: n.value ? ' [' + n.value + '] ' : ' [____] ', a: 1 }, blockOf(n) || doc.body);
        } else if (tag === 'BR') {
          cur = null;
        } else if (tag === 'LABEL' && cur && cur.segs.length) {
          push({ t: '   ' }, blockOf(n) || doc.body);   // keep answer options apart
        }
        continue;
      }
      var text = n.nodeValue.replace(/\s+/g, ' ');
      if (!text.trim() && !(cur && cur.segs.length)) continue;
      var mi = markInfo(n);
      var seg = { t: text };
      if (mi.s.length) seg.s = mi.s.join(' ');
      if (mi.l) seg.l = mi.l;
      if (mi.g) seg.g = mi.g;
      if (mi.c) seg.c = mi.c;
      if (mi.n) seg.n = mi.n;
      push(seg, blockOf(n) || doc.body);
    }
    return blocks.map(function (b) {
      b.segs.forEach(function (sg) { sg.t = sg.t.replace(/\s+/g, ' '); });
      if (b.segs.length) { b.segs[0].t = b.segs[0].t.replace(/^\s+/, ''); var e = b.segs[b.segs.length - 1]; e.t = e.t.replace(/\s+$/, ''); }
      b.segs = b.segs.filter(function (sg) { return sg.t; });
      return b;
    }).filter(function (b) { return b.segs.some(function (sg) { return sg.t.trim(); }); });
  }

  // ---- answers (restore) ----
  // Puts the student's answers back (from their finished attempt or an
  // earlier studio session). Every answer is checked with the file's own
  // getUserAnswer(); anything that didn't land yet (e.g. Part 3 is only
  // built when its tab is opened) stays pending and is retried whenever the
  // page changes, so nothing is silently lost.
  var pending = {};
  var retryUntil = 0;
  window.__anPendingGet = function () { return pending; };
  function normA(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function numsOf(str) { var m = String(str || '').match(/\d+/g); return m ? m.map(Number) : []; }
  function labelText(inp) {
    var l = inp.closest ? inp.closest('label') : null;
    if (!l && inp.id) l = doc.querySelector('label[for="' + inp.id + '"]');
    return l ? l.textContent : '';
  }
  function fire(el) {
    try { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } catch (x) {}
  }
  function choose(list, val) {
    var v = normA(val), hit = null;
    for (var i = 0; i < list.length && !hit; i++) if (normA(list[i].value) === v) hit = list[i];
    for (var k = 0; k < list.length && !hit; k++) {
      var t = normA(labelText(list[k])).replace(/^[a-z]\s*[.)]?\s+/, '');
      if (t && (t === v || normA(labelText(list[k])) === v)) hit = list[k];
    }
    return hit;
  }
  function setAnswer(q, val) {
    if (val === null || val === undefined || val === '') return;
    if (typeof window.__ttSetAnswer === 'function') { window.__ttSetAnswer(q, val); return; }
    var el = doc.getElementById('q' + q);
    if (el && (el.tagName === 'INPUT' && !/^(radio|checkbox)$/i.test(el.type) || el.tagName === 'TEXTAREA')) { el.value = val; fire(el); return; }
    if (el && el.tagName === 'SELECT') {
      var opt = choose(el.options, val);
      el.value = opt ? opt.value : val; fire(el); return;
    }
    var group = doc.querySelectorAll('input[name="q' + q + '"]');
    if (!group.length && doc.getElementById('slot' + q)) { fillSlot(q, val); return; }
    if (!group.length) {
      var namedSel = doc.querySelector('select[name="q' + q + '"], select[data-q="' + q + '"]');
      if (namedSel) { var o2 = choose(namedSel.options, val); namedSel.value = o2 ? o2.value : val; fire(namedSel); return; }
      var zone = dropZone(q, el);
      if (zone) { dropInto(zone, q, val); return; }
    }
    if (!group.length) {
      // multi-answer groups: named like "q21_22" / "q21-22", marked with
      // data-qwrap-multi="23,24", or named after their first question ("m23" holds 23 and 24)
      var all = doc.querySelectorAll('input[type="checkbox"], input[type="radio"]');
      var g = [];
      for (var i = 0; i < all.length; i++) if (numsOf(all[i].name).indexOf(Number(q)) >= 0) g.push(all[i]);
      if (!g.length) {
        var wraps = doc.querySelectorAll('[data-qwrap-multi]');
        for (var w = 0; w < wraps.length && !g.length; w++) {
          if (numsOf(wraps[w].getAttribute('data-qwrap-multi')).indexOf(Number(q)) >= 0) g = Array.prototype.slice.call(wraps[w].querySelectorAll('input[type="checkbox"], input[type="radio"]'));
        }
      }
      if (!g.length) {
        for (var back = 1; back <= 2 && !g.length; back++) {
          for (var j = 0; j < all.length; j++) if (all[j].type === 'checkbox' && numsOf(all[j].name).indexOf(Number(q) - back) >= 0) g.push(all[j]);
        }
      }
      group = g;
    }
    if (group.length) {
      var hit = choose(group, val);
      if (hit && !hit.checked) { hit.checked = true; fire(hit); }
      return;
    }
    fillSlot(q, val);
  }
  // ---- matching by drag-and-drop (gap is a div, not a form field) ----
  function dropZone(q, el) {
    if (el && !/^(INPUT|SELECT|TEXTAREA|OPTION)$/.test(el.tagName)) return el;
    return doc.querySelector('[data-q="' + q + '"]:not(input):not(select):not(textarea), [data-question="' + q + '"]:not(input):not(select), #drop' + q + ', #drop-' + q + ', #zone' + q + ', #gap' + q + ', #ans' + q);
  }
  function chipValue(c) {
    var v = c.getAttribute('data-val') || c.getAttribute('data-value') || c.getAttribute('data-letter') || c.getAttribute('data-option') || c.getAttribute('data-answer') || c.getAttribute('data-id');
    return v != null ? v : '';
  }
  function findChip(zone, val) {
    var v = normA(val);
    var list = doc.querySelectorAll('[draggable="true"], .drag-item, .chip, .option, .draggable, [data-val], [data-value], [data-letter], [data-option]');
    var best = null;
    for (var i = 0; i < list.length && !best; i++) {
      var c = list[i];
      if (c === zone || zone.contains(c) || c.contains(zone)) continue;
      if (/^(INPUT|SELECT|OPTION|TEXTAREA)$/.test(c.tagName)) continue;
      if (normA(chipValue(c)) === v) best = c;
    }
    for (var k = 0; k < list.length && !best; k++) {
      var d = list[k];
      if (d === zone || zone.contains(d) || d.contains(zone) || /^(INPUT|SELECT|OPTION|TEXTAREA)$/.test(d.tagName)) continue;
      var t = normA(d.textContent);
      // "C", "C. some text", "C some text", or the full option text
      if (t === v || (v.length <= 3 && (t.indexOf(v + ' ') === 0 || t.indexOf(v + '.') === 0 || t.indexOf(v + ')') === 0)) || (v.length > 3 && t.replace(/^[a-z]{1,3}\s*[.)]?\s+/, '') === v.replace(/^[a-z]{1,3}\s*[.)]?\s+/, ''))) best = d;
    }
    return best;
  }
  function dropInto(zone, q, val) {
    var chip = findChip(zone, val);
    if (chip) {
      try {
        var dt = new DataTransfer();
        var opt = { bubbles: true, cancelable: true, dataTransfer: dt };
        chip.dispatchEvent(new DragEvent('dragstart', opt));
        if (!dt.types.length) { var cv = chipValue(chip) || chip.id || chip.textContent.trim(); dt.setData('text/plain', cv); dt.setData('text', cv); }
        zone.dispatchEvent(new DragEvent('dragenter', opt));
        zone.dispatchEvent(new DragEvent('dragover', opt));
        zone.dispatchEvent(new DragEvent('drop', opt));
        chip.dispatchEvent(new DragEvent('dragend', opt));
      } catch (x) {}
      if (landed(q, val)) return;
      // tap-to-place layouts: pick the option, then tap the gap
      try { chip.click(); zone.click(); } catch (x) {}
      if (landed(q, val)) return;
    }
    // last resort: show it in the gap (the check still counts it, see __anPendingGet)
    if (!zone.textContent.trim()) {
      zone.dataset.val = chip ? (chipValue(chip) || val) : val;
      zone.textContent = chip ? chip.textContent.trim() : val;
      zone.classList.add('filled');
    }
  }
  function fillSlot(q, val) {
    var slot = doc.getElementById('slot' + q);
    if (slot) {
      // drag-and-drop: copy the matching option into the gap the way the file does
      var opts = doc.querySelectorAll('[data-val]');
      var chip = null;
      for (var o = 0; o < opts.length && !chip; o++) {
        var op = opts[o];
        if (op === slot || op.id === slot.id || op.classList.contains('drop')) continue;
        if (normA(op.getAttribute('data-val')) === normA(val) && (!slot.dataset.group || !op.dataset.group || op.dataset.group === slot.dataset.group)) chip = op;
      }
      slot.dataset.val = chip ? chip.getAttribute('data-val') : val;
      slot.dataset.usedChip = slot.dataset.val;
      if (chip) { slot.innerHTML = chip.innerHTML; if (slot.dataset.group) { var grp = doc.querySelector('[data-noreuse="' + slot.dataset.group + '"]'); if (grp) chip.classList.add('used'); } }
      else slot.textContent = val;
      slot.classList.add('filled');
    }
  }
  function landed(q, val) {
    if (typeof window.getUserAnswer !== 'function') return true;
    var cur;
    try { cur = window.getUserAnswer(Number(q)); } catch (x) { return false; }
    if (cur === undefined) return true;
    var c = normA(cur), v = normA(val);
    if (!c) return false;
    // matching options are often saved as "C. Cafe" but read back as "C" (or the other way round)
    return c === v || (c.length <= 3 && /^[a-z]{1,3}[.) ]/.test(v) && v.indexOf(c) === 0) || (v.length <= 3 && /^[a-z]{1,3}[.) ]/.test(c) && c.indexOf(v) === 0);
  }
  var reportTimer = null;
  function tryPending() {
    Object.keys(pending).forEach(function (q) {
      setAnswer(q, pending[q]);
      if (landed(q, pending[q])) delete pending[q];
    });
    if (typeof window.updateAllCounts === 'function') try { window.updateAllCounts(); } catch (x) {}
    if (typeof window.refreshQNav === 'function') try { window.refreshQNav(); } catch (x) {}
    clearTimeout(reportTimer);
    reportTimer = setTimeout(function () { post({ kind: 'restore', pending: Object.keys(pending) }); }, 50);
  }
  var moTimer = null;
  var mo = new MutationObserver(function () {
    if (!Object.keys(pending).length || Date.now() > retryUntil) return;
    clearTimeout(moTimer);
    moTimer = setTimeout(tryPending, 250);
  });
  mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  // once the student changes an answer themselves, stop restoring it
  doc.addEventListener('input', function (ev) {
    if (!ev.isTrusted || !ev.target) return;
    numsOf(ev.target.id || ev.target.name).forEach(function (n) { delete pending[n]; });
  }, true);
  doc.addEventListener('click', function () {
    if (Object.keys(pending).length && Date.now() < retryUntil) setTimeout(tryPending, 300);
  }, true);

  // ---- right / wrong marks on the test itself (from the checked answers) ----
  var resRows = [];
  function resStyle() {
    if (doc.getElementById('an-res-style')) return;
    var st = doc.createElement('style'); st.id = 'an-res-style';
    st.textContent = '.an-res-ok{outline:2px solid #16a34a !important;outline-offset:1px;background-color:rgba(22,163,74,.08) !important;border-radius:4px}' +
      '.an-res-bad{outline:2px solid #dc2626 !important;outline-offset:1px;background-color:rgba(220,38,38,.07) !important;border-radius:4px}' +
      '.an-res-key{display:inline-flex;align-items:center;gap:3px;margin:0 4px;padding:1px 7px;border-radius:999px;font:700 12px/1.6 system-ui,sans-serif;background:#dcfce7;color:#166534;white-space:nowrap;vertical-align:middle}' +
      '.an-res-key.miss{background:#fef3c7;color:#92400e}' +
      '.an-res-q{display:inline-grid;place-items:center;min-width:18px;height:18px;margin-right:3px;border-radius:50%;font:800 10.5px/1 system-ui,sans-serif;color:#fff;vertical-align:middle}' +
      '.an-res-q.ok{background:#16a34a}.an-res-q.bad{background:#dc2626}.an-flash{outline:3px solid #5651c9 !important;outline-offset:2px}';
    (doc.head || doc.documentElement).appendChild(st);
  }
  function clearRes() {
    Array.prototype.forEach.call(doc.querySelectorAll('.an-res-ok,.an-res-bad'), function (e) { e.classList.remove('an-res-ok', 'an-res-bad'); });
    Array.prototype.forEach.call(doc.querySelectorAll('.an-res-key,.an-res-q'), function (e) { e.parentNode && e.parentNode.removeChild(e); });
  }
  // the element(s) that show the answer to question q
  function resTargets(q) {
    var el = doc.getElementById('q' + q);
    if (el && !/^(radio|checkbox)$/i.test(el.type || '')) return { box: el, after: el };
    var group = doc.querySelectorAll('input[name="q' + q + '"]');
    if (group.length) {
      var checked = Array.prototype.filter.call(group, function (i) { return i.checked; });
      var pick = (checked[0] || group[0]);
      var lab = pick.closest('label') || pick.parentElement;
      var wrap = group[group.length - 1].closest('label') || group[group.length - 1].parentElement;
      return { box: checked.length ? lab : null, after: wrap };
    }
    var sl = doc.getElementById('slot' + q) || dropZone(q, null);
    if (sl) return { box: sl, after: sl };
    var sel = doc.querySelector('select[name="q' + q + '"], select[data-q="' + q + '"]');
    if (sel) return { box: sel, after: sel };
    return null;
  }
  // once the student changes an answer, the old marks are out of date
  function onAnswerEdit(e) {
    if (!resRows.length || !e.isTrusted) return;
    clearRes(); resRows = [];
    post({ kind: 'results-cleared' });
  }
  doc.addEventListener('input', onAnswerEdit, true);
  doc.addEventListener('change', onAnswerEdit, true);
  function showRes(rows, hideKey) {
    clearRes();
    resRows = rows || [];
    if (!resRows.length) return;
    resStyle();
    resRows.forEach(function (r) {
      var t = resTargets(r.q);
      if (!t) return;
      if (t.box) t.box.classList.add(r.correct ? 'an-res-ok' : 'an-res-bad');
      if (!r.correct && !hideKey && t.after && t.after.parentNode) {
        var k = doc.createElement('span');
        var given = r.answer != null && r.answer !== '';
        k.className = 'an-res-key' + (given ? '' : ' miss');
        k.setAttribute('data-an-skip', '1');
        k.textContent = (given ? '✓ ' : 'No answer · ✓ ') + (Array.isArray(r.correctAnswer) ? r.correctAnswer.join(' / ') : String(r.correctAnswer == null ? '' : r.correctAnswer).replace(/\|/g, ' / '));
        t.after.parentNode.insertBefore(k, t.after.nextSibling);
      }
    });
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.source !== 'ielts-analysis-parent') return;
    if (d.cmd === 'results') { try { showRes(d.rows, d.hideKey); } catch (x) {} return; }
    if (d.cmd === 'goto-q') {
      // let the test switch to the right passage / part first, using its own
      // navigation when it has one (goToQ / switchPart / showPart …)
      try {
        if (typeof window.goToQ === 'function') window.goToQ(d.q);
        else if (typeof window.goToQuestion === 'function') window.goToQuestion(d.q);
        else {
          var pq = window.PART_QS || window.partQs || null, partN = null;
          if (pq) Object.keys(pq).forEach(function (k) { if ((pq[k] || []).indexOf(Number(d.q)) >= 0) partN = Number(k); });
          var sw = window.switchPart || window.showPart || window.goToPart || window.setPart;
          if (partN != null && typeof sw === 'function') sw(partN);
        }
      } catch (x) {}
      var tq = resTargets(d.q);
      var node = tq && (tq.box || tq.after);
      if (node) { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); node.classList.add('an-flash'); setTimeout(function () { node.classList.remove('an-flash'); }, 1400); }
      return;
    }
    if (d.cmd === 'render') render(d.marks);
    else if (d.cmd === 'clear-sel') { try { window.getSelection().removeAllRanges(); } catch (x) {} }
    else if (d.cmd === 'focus') {
      var el = doc.querySelector('mark.an-m[data-an="' + d.id + '"]');
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('an-flash');
        setTimeout(function () { el.classList.remove('an-flash'); }, 1400);
      }
    } else if (d.cmd === 'snapshot') {
      var blocks = [];
      try { blocks = snapshot(); } catch (x) { blocks = []; }
      post({ kind: 'snapshot', id: d.id, blocks: blocks });
    } else if (d.cmd === 'answers') {
      var a = d.answers || {};
      pending = {};
      Object.keys(a).forEach(function (q) { if (a[q] !== null && a[q] !== undefined && a[q] !== '') pending[q] = a[q]; });
      retryUntil = Date.now() + 10 * 60 * 1000;
      tryPending();
      [300, 1000, 2500, 5000].forEach(function (t) { setTimeout(function () { if (Object.keys(pending).length) tryPending(); }, t); });
    }
  });
  post({ kind: 'ready' });
}
