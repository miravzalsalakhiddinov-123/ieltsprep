// Turns a task made in the admin question studio into a self-contained test
// page that follows the same contract as uploaded test files (ANSWERS,
// PART_QS, getUserAnswer, isCorrect, checkAnswers + .q-block markup), so the
// bridge and the analysis kit treat both exactly the same way.
//
// data = {
//   start: 1,                                   // first question number
//   passage: { title, text },                   // reading (paragraphs split by blank lines, "[A] ..." = labelled)
//   transcript: '',                             // listening (optional)
//   groups: [{ kind: 'gap'|'tfng'|'ynng'|'single'|'multi'|'match',
//              title, instruction, options: 'A ...\nB ...' (match),
//              items: [{ text, answer, options: 'A ...\nB ...' (single/multi) }] }]
// }

export const GROUP_KINDS = [
  { key: 'gap', label: 'Gap fill (notes, sentence, summary, table, flow-chart, form, short answer)', short: 'Gap fill' },
  { key: 'tfng', label: 'True / False / Not Given', short: 'TFNG' },
  { key: 'ynng', label: 'Yes / No / Not Given', short: 'YNNG' },
  { key: 'single', label: 'Multiple choice — one answer', short: 'MCQ (one)' },
  { key: 'multi', label: 'Multiple choice — choose TWO/THREE', short: 'MCQ (two+)' },
  { key: 'match', label: 'Matching (headings, information, features, endings, map labels)', short: 'Matching' }
];

export const DEFAULT_INSTRUCTIONS = {
  gap: 'Complete the notes below. Choose NO MORE THAN TWO WORDS from the text for each answer.',
  tfng: 'Do the following statements agree with the information given in the text? Write TRUE, FALSE or NOT GIVEN.',
  ynng: 'Do the following statements agree with the claims of the writer? Write YES, NO or NOT GIVEN.',
  single: 'Choose the correct letter, A, B, C or D.',
  multi: 'Choose TWO letters, A–E.',
  match: 'Choose the correct letter from the list below.'
};

// How many question numbers each item uses.
export function itemSpan(kind, item) {
  if (kind !== 'multi') return 1;
  const n = String(item?.answer || '').split(/[,\s]+/).filter(Boolean).length;
  return Math.max(2, n || 2);
}

export function numberGroups(data) {
  let n = parseInt(data?.start, 10) || 1;
  return (data?.groups || []).map(g => {
    const from = n;
    const items = (g.items || []).map(it => {
      const span = itemSpan(g.kind, it);
      const nums = Array.from({ length: span }, (_, i) => n + i);
      n += span;
      return { ...it, nums };
    });
    return { ...g, from, to: n - 1, items };
  });
}

function runtime(DATA) {
  var root = document.getElementById('tt-root');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function inline(s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>'); }
  function lines(s) { return String(s || '').split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function optList(s) {
    return lines(s).map(function (l) {
      var m = l.match(/^([A-Za-z]{1,4}|[ivxlc]{1,6})[.)\s]\s*(.*)$/);
      return m ? { key: m[1], text: m[2] } : { key: l, text: '' };
    });
  }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[‘’`]/g, "'").replace(/\s+/g, ' ').replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '').trim();
  }
  var TF = { t: 'TRUE', true: 'TRUE', f: 'FALSE', false: 'FALSE', ng: 'NOT GIVEN', 'not given': 'NOT GIVEN', y: 'YES', yes: 'YES', n: 'NO', no: 'NO' };
  function tf(s) { var k = norm(s); return TF[k] || String(s || '').toUpperCase().trim(); }
  function alts(ans) {
    var out = [];
    String(ans || '').split(/\s*[\/|]\s*/).forEach(function (a) {
      if (!a.trim()) return;
      out.push(norm(a.replace(/\(([^)]*)\)/g, ' ')));
      out.push(norm(a.replace(/[()]/g, '')));
    });
    return out.filter(Boolean);
  }

  var n = parseInt(DATA.start, 10) || 1;
  var Q = {};          // number -> { kind, item, idx }
  var ANSWERS = {};
  var nums = [];
  var html = '';
  var hasPassage = DATA.passage && String(DATA.passage.text || '').trim();

  if (hasPassage) {
    html += '<section class="tt-passage">';
    if (DATA.passage.title) html += '<h2>' + inline(DATA.passage.title) + '</h2>';
    String(DATA.passage.text).split(/\n\s*\n/).forEach(function (p) {
      p = p.trim(); if (!p) return;
      var m = p.match(/^\[([A-Z])\]\s*([\s\S]*)$/);
      if (m) html += '<p class="tt-para"><span class="tt-plabel">' + m[1] + '</span>' + inline(m[2]).replace(/\n/g, '<br>') + '</p>';
      else html += '<p>' + inline(p).replace(/\n/g, '<br>') + '</p>';
    });
    html += '</section>';
  }

  html += '<section class="tt-questions">';
  (DATA.groups || []).forEach(function (g, gi) {
    var items = g.items || [];
    var from = n;
    var span = 0;
    items.forEach(function (it) { span += g.kind === 'multi' ? Math.max(2, String(it.answer || '').split(/[,\s]+/).filter(Boolean).length || 2) : 1; });
    var to = n + span - 1;
    html += '<div class="q-block" data-kind="' + g.kind + '"><div class="q-block-title">Questions ' + from + (to > from ? '–' + to : '') + '</div>';
    if (g.instruction) html += '<div class="q-block-instr">' + inline(g.instruction).replace(/\n/g, '<br>') + '</div>';
    if (g.title) html += '<h3 class="tt-gtitle">' + inline(g.title) + '</h3>';
    var gOpts = optList(g.options);
    if (g.kind === 'match' && gOpts.length) {
      html += '<div class="tt-optbox">' + gOpts.map(function (o) { return '<div><b>' + esc(o.key) + '</b> ' + inline(o.text) + '</div>'; }).join('') + '</div>';
    }
    items.forEach(function (it, ii) {
      if (g.kind === 'multi') {
        var answers = String(it.answer || '').split(/[,\s]+/).filter(Boolean).map(function (x) { return x.toUpperCase(); });
        var k = Math.max(2, answers.length || 2);
        var qs = []; for (var a = 0; a < k; a++) qs.push(n + a);
        qs.forEach(function (q, j) { Q[q] = { kind: 'multi', item: it, set: answers, pos: j, qs: qs, name: 'm' + gi + '_' + ii }; ANSWERS[q] = answers.join(' / '); nums.push(q); });
        html += '<div class="tt-item" data-qs="' + qs.join(' ') + '"><div class="tt-stem"><span class="qn">' + qs[0] + '–' + qs[qs.length - 1] + '</span> ' + inline(it.text) + '</div>';
        html += optList(it.options).map(function (o) {
          return '<label class="tt-opt"><input type="checkbox" name="m' + gi + '_' + ii + '" value="' + esc(o.key) + '"> <b>' + esc(o.key) + '</b> ' + inline(o.text) + '</label>';
        }).join('');
        html += '<div class="tt-fb"></div></div>';
        n += k;
        return;
      }
      var q = n++;
      nums.push(q);
      Q[q] = { kind: g.kind, item: it };
      ANSWERS[q] = (g.kind === 'tfng' || g.kind === 'ynng') ? tf(it.answer) : String(it.answer || '');
      html += '<div class="tt-item" data-qs="' + q + '">';
      if (g.kind === 'gap') {
        var box = '<span class="qn">' + q + '</span><input type="text" id="q' + q + '" autocomplete="off" spellcheck="false">';
        var t = inline(it.text || '');
        html += '<div class="tt-stem tt-gap">' + (/_{2,}|\{\}/.test(t) ? t.replace(/_{2,}|\{\}/, box) : t + ' ' + box) + '</div>';
      } else if (g.kind === 'tfng' || g.kind === 'ynng') {
        var choices = g.kind === 'tfng' ? ['TRUE', 'FALSE', 'NOT GIVEN'] : ['YES', 'NO', 'NOT GIVEN'];
        html += '<div class="tt-stem"><span class="qn">' + q + '</span> ' + inline(it.text) + '</div><div class="tt-row">' +
          choices.map(function (c) { return '<label class="tt-pill"><input type="radio" name="q' + q + '" value="' + c + '"> ' + c + '</label>'; }).join('') + '</div>';
      } else if (g.kind === 'single') {
        ANSWERS[q] = String(it.answer || '').trim().toUpperCase();
        html += '<div class="tt-stem"><span class="qn">' + q + '</span> ' + inline(it.text) + '</div>' + optList(it.options).map(function (o) {
          return '<label class="tt-opt"><input type="radio" name="q' + q + '" value="' + esc(o.key) + '"> <b>' + esc(o.key) + '</b> ' + inline(o.text) + '</label>';
        }).join('');
      } else if (g.kind === 'match') {
        ANSWERS[q] = String(it.answer || '').trim();
        html += '<div class="tt-stem tt-match"><span class="qn">' + q + '</span> <span>' + inline(it.text) + '</span> <select id="q' + q + '"><option value=""></option>' +
          gOpts.map(function (o) { return '<option value="' + esc(o.key) + '">' + esc(o.key) + '</option>'; }).join('') + '</select></div>';
      }
      html += '<div class="tt-fb"></div></div>';
    });
    html += '</div>';
  });
  html += '<div class="tt-actions"><button type="button" class="tt-check" onclick="checkAnswers()">Check answers</button><span id="tt-score"></span></div>';
  if (String(DATA.transcript || '').trim()) {
    html += '<details class="tt-transcript"><summary>Transcript</summary>' +
      String(DATA.transcript).split(/\n\s*\n/).map(function (p) { return '<p>' + inline(p.trim()).replace(/\n/g, '<br>') + '</p>'; }).join('') + '</details>';
  }
  html += '</section>';
  root.className = hasPassage ? 'tt-two' : 'tt-one';
  root.innerHTML = html;

  window.ANSWERS = ANSWERS;
  window.PART_QS = { 1: nums };

  function multiPicked(info) {
    var boxes = document.querySelectorAll('input[name="' + info.name + '"]:checked');
    var out = []; for (var i = 0; i < boxes.length; i++) out.push(boxes[i].value.toUpperCase());
    return out.sort();
  }
  window.getUserAnswer = function (q) {
    var info = Q[q]; if (!info) return null;
    if (info.kind === 'multi') { var p = multiPicked(info); return p[info.pos] || ''; }
    if (info.kind === 'tfng' || info.kind === 'ynng' || info.kind === 'single') {
      var r = document.querySelector('input[name="q' + q + '"]:checked'); return r ? r.value : '';
    }
    var el = document.getElementById('q' + q); return el ? el.value.trim() : '';
  };
  window.isCorrect = function (q, ans) {
    var info = Q[q]; if (!info || ans == null || ans === '') return false;
    if (info.kind === 'multi') {
      var picked = multiPicked(info);
      return info.set.indexOf(String(ans).toUpperCase()) >= 0 && picked.length <= info.set.length;
    }
    if (info.kind === 'tfng' || info.kind === 'ynng') return tf(ans) === ANSWERS[q];
    if (info.kind === 'single' || info.kind === 'match') return norm(ans) === norm(ANSWERS[q]);
    return alts(ANSWERS[q]).indexOf(norm(ans)) >= 0;
  };
  window.__ttSetAnswer = function (q, val) {
    var info = Q[q]; if (!info) return;
    if (info.kind === 'multi') {
      var b = document.querySelector('input[name="' + info.name + '"][value="' + String(val).replace(/"/g, '') + '"]');
      if (b) b.checked = true; return;
    }
    var radios = document.querySelectorAll('input[name="q' + q + '"]');
    if (radios.length) { for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === val; return; }
    var el = document.getElementById('q' + q); if (el) el.value = val;
  };
  window.checkAnswers = function () {
    var right = 0;
    var items = document.querySelectorAll('.tt-item');
    for (var i = 0; i < items.length; i++) {
      var it = items[i], qs = it.getAttribute('data-qs').split(' ').map(Number);
      var ok = 0;
      qs.forEach(function (q) { if (window.isCorrect(q, window.getUserAnswer(q))) ok++; });
      right += ok;
      it.classList.remove('ok', 'bad', 'part');
      it.classList.add(ok === qs.length ? 'ok' : ok ? 'part' : 'bad');
      var fb = it.querySelector('.tt-fb');
      if (fb) fb.innerHTML = ok === qs.length ? '✓ Correct' : '✗ Answer: <b>' + esc(ANSWERS[qs[0]]) + '</b>';
    }
    var sc = document.getElementById('tt-score');
    if (sc) sc.textContent = right + ' / ' + nums.length + ' correct';
  };
}

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{font:16px/1.65 Georgia,"Times New Roman",serif;color:#1f2330;background:#fff}
#tt-root.tt-two{display:grid;grid-template-columns:1fr 1fr;height:100%}
#tt-root.tt-one{max-width:820px;margin:0 auto}
.tt-passage,.tt-questions{padding:26px 30px 60px;overflow:auto}
#tt-root.tt-two .tt-passage,#tt-root.tt-two .tt-questions{height:100%}
.tt-passage{border-right:1px solid #e6e6ef;background:#fcfcfe}
.tt-passage h2{font-size:21px;margin:0 0 14px;line-height:1.3}
.tt-passage p{margin:0 0 14px}
.tt-plabel{display:inline-block;font:700 13px/1 system-ui,sans-serif;background:#5651c9;color:#fff;border-radius:5px;padding:4px 7px;margin-right:8px;vertical-align:2px}
.tt-questions{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:15px}
.q-block{margin:0 0 26px}
.q-block-title{font-weight:800;font-size:16px;margin-bottom:4px}
.q-block-instr{color:#555a6e;margin-bottom:12px;font-size:14px}
.tt-gtitle{font-size:15px;margin:6px 0 10px}
.tt-optbox{border:1px solid #e3e3ee;border-radius:10px;padding:10px 14px;margin-bottom:12px;background:#fafaff;display:grid;gap:4px}
.tt-item{padding:8px 10px;border-radius:10px;margin-bottom:6px;border:1px solid transparent}
.tt-item.ok{background:#ecfdf3;border-color:#bbf7d0}
.tt-item.bad{background:#fef2f2;border-color:#fecaca}
.tt-item.part{background:#fffbeb;border-color:#fde68a}
.tt-fb{font-size:13px;color:#555a6e}
.tt-fb:empty{display:none}
.tt-item.ok .tt-fb{color:#15803d}.tt-item.bad .tt-fb{color:#b91c1c}
.qn{display:inline-flex;min-width:24px;height:22px;align-items:center;justify-content:center;border:1.5px solid #1f2330;border-radius:5px;font:700 12px/1 system-ui,sans-serif;margin-right:6px;padding:0 4px}
.tt-gap input,.tt-match select{font:inherit;font-size:15px;border:1.5px solid #c9c9d9;border-radius:7px;padding:3px 8px;min-width:150px;background:#fff;color:inherit}
.tt-gap input:focus,.tt-match select:focus{outline:2px solid #5651c955;border-color:#5651c9}
.tt-row{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.tt-pill{border:1.5px solid #d6d6e4;border-radius:999px;padding:3px 12px;font-size:13px;font-weight:600;cursor:pointer}
.tt-pill:has(input:checked){border-color:#5651c9;background:#5651c914}
.tt-pill input{display:none}
.tt-opt{display:block;padding:5px 8px;border-radius:8px;cursor:pointer}
.tt-opt:hover{background:#f4f4fb}
.tt-stem{margin-bottom:2px}
.tt-actions{display:flex;align-items:center;gap:14px;margin:10px 0 18px}
.tt-check{font:700 14px system-ui,sans-serif;background:#5651c9;color:#fff;border:0;border-radius:10px;padding:10px 18px;cursor:pointer}
#tt-score{font-weight:700}
.tt-transcript{border:1px solid #e3e3ee;border-radius:10px;padding:10px 16px;font-family:Georgia,serif;line-height:1.7}
.tt-transcript summary{cursor:pointer;font:700 14px system-ui,sans-serif}
@media (max-width:760px){#tt-root.tt-two{display:block;height:auto}#tt-root.tt-two .tt-passage,#tt-root.tt-two .tt-questions{height:auto;overflow:visible}.tt-passage{border-right:0;border-bottom:1px solid #e6e6ef}}
`;

export function buildTaskHtml(data, title = 'Task') {
  const json = JSON.stringify(data || {}).replace(/</g, '\\u003c');
  const safeTitle = String(title).replace(/[<&]/g, '');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>${CSS}</style></head>` +
    `<body><div id="tt-root"></div><script>(${runtime.toString()})(${json});<\/script></body></html>`;
}
