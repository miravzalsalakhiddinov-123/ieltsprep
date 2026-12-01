// Browser copy of classifyKinds() from server/lib/questionTypes.js — keep the
// two identical. It is injected into the test page (TestRunner's bridge
// script) to tag every answer with its question kind at marking time. The
// Analytics page re-classifies on the server from the test file anyway, so
// these tags are only a fallback for tests whose file was later deleted.
/* eslint-disable no-var */
export function classifyKinds(document) {
  var map = {};
  var blocks = document.querySelectorAll('.q-block');
  for (var bi = 0; bi < blocks.length; bi++) {
    var block = blocks[bi];
    var titleEl = block.querySelector('.q-block-title');
    var instrEl = block.querySelector('.q-block-instr');
    var title = titleEl ? (titleEl.textContent || '') : '';
    var instr = (instrEl ? (instrEl.textContent || '') : '').toLowerCase().replace(/\s+/g, ' ');
    var text = (block.textContent || '').replace(/\s+/g, ' ');
    var lower = text.toLowerCase();
    // Some files have no separate instruction element: use the start of the block.
    if (!instr) instr = lower.slice(0, 400);

    // Question numbers: the title range is the most reliable ("Questions 21–25", "21 and 22").
    var nums = [];
    var add = function (n) { if (!isNaN(n) && n > 0 && n <= 60 && nums.indexOf(n) === -1) nums.push(n); };
    var range = title.match(/(\d+)\s*(?:[–—-]|to|and)\s*(\d+)/i);
    if (range) {
      for (var i = parseInt(range[1], 10); i <= parseInt(range[2], 10) && i - parseInt(range[1], 10) < 30; i++) add(i);
    } else {
      var els = block.querySelectorAll('[data-q], input, select, textarea');
      for (var ei = 0; ei < els.length; ei++) {
        var el = els[ei];
        var dq = el.getAttribute('data-q');
        if (dq) { add(parseInt(dq, 10)); continue; }
        var nm = (el.getAttribute('name') || el.getAttribute('id') || '').match(/^q(\d+)(?:[_-](\d+))?/i);
        if (nm) { add(parseInt(nm[1], 10)); if (nm[2]) add(parseInt(nm[2], 10)); }
      }
      if (!nums.length) { var single = title.match(/(\d+)/); if (single) add(parseInt(single[1], 10)); }
    }
    if (!nums.length) continue;

    var hasTable = !!block.querySelector('table');
    var hasMatch = !!block.querySelector('.match-slot, .chip, [data-group], select, .drop-zone, .drag-item');
    var hasRadio = !!block.querySelector('input[type=radio]');
    var hasCheckbox = !!block.querySelector('input[type=checkbox]');
    var hasFill = !!block.querySelector('input.fill, input[type=text], input:not([type]), textarea');
    var hasImg = !!block.querySelector('img, svg, canvas');
    var hasNotesBox = !!block.querySelector('.notes-box, .notes');
    var hasFlowEl = !!block.querySelector('.flow-chart, .flowchart, .flow');

    var kind = null;
    if (hasCheckbox || /choose (two|three|2|3)\b|which (two|three)\b|(two|three) (correct )?(answers|letters|options|things|statements|reasons)/.test(instr)) kind = 'mc2';
    else if (/\byes\b[^.]*\bno\b[^.]*not given/.test(instr) || (/\bYES\b/.test(text) && /\bNOT GIVEN\b/.test(text) && !/\bTRUE\b/.test(text))) kind = 'ynng';
    else if (/\btrue\b[^.]*\bfalse\b[^.]*not given/.test(instr) || (/\bTRUE\b/.test(text) && /\bFALSE\b/.test(text))) kind = 'tfng';
    else if (/heading/.test(instr)) kind = 'headings';
    else if (/sentence ending|correct ending|complete each sentence with the correct|endings? [a-z]\b/.test(instr)) kind = 'endings';
    else if (/(which|what) (paragraph|section)|contains? the following information|following information/.test(instr)) kind = 'paragraph';
    else if (hasFlowEl || /flow[\s-]?chart/.test(instr)) kind = 'flow';
    else if (/\btable\b/.test(instr)) kind = 'table';
    else if (/\b(diagram|map|plan)\b|label the/.test(instr)) kind = 'diagram';
    else if (/\bform\b/.test(instr)) kind = 'form';
    else if (/summary/.test(instr)) kind = 'summary';
    else if (/\bnotes?\b/.test(instr) || hasNotesBox) kind = 'notes';
    else if (/complete (the|each) sentences?|sentences? below/.test(instr)) kind = 'sentence';
    else if (/answer the questions?|short[- ]answer/.test(instr) && !hasRadio) kind = 'short';
    else if (hasMatch || /\bmatch\b|from the box|list of|next to questions?|classify|which (person|researcher|writer|scientist|company)/.test(instr)) kind = 'matching';
    else if (hasRadio || /choose the correct letter|correct answer/.test(instr)) kind = 'mc1';
    else if (hasTable && hasFill) kind = 'table';
    else if (hasImg && hasFill) kind = 'diagram';
    else if (hasFill) kind = 'fill';
    else kind = 'other';

    for (var k = 0; k < nums.length; k++) map[nums[k]] = kind;
  }
  return map;
}
