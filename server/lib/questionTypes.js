// lib/questionTypes.js — IELTS question types for Reading and Listening.
//
// Each uploaded test groups its questions into ".q-block" sections with a
// title ("Questions 14–19") and an instruction ("Choose the correct
// heading…"). classifyKinds() reads that structure and gives every question
// number a *kind* (notes, tfng, mc2, …). labelFor() turns a kind into the
// official type name for the section (and, for Listening note completion, the
// part). The Analytics page re-classifies from the test file itself, so a
// better classifier improves every past attempt too — results are cached per
// test in test_qtypes (bump CLASSIFIER_VERSION when the rules change).
//
// The browser has a copy of classifyKinds (client/src/utils/questionTypes.js)
// that tags answers live; keep the two in sync.

const CLASSIFIER_VERSION = 2;

const READING_TYPES = [
  'Note Completion',
  'True / False / Not Given',
  'Matching Paragraph Information',
  'Matching Headings',
  'Summary Completion',
  'Multiple Choice I (one answer)',
  'Multiple Choice II (two answers)',
  'Matching Features',
  'Table Completion',
  'Diagram Label Completion',
  'Yes / No / Not Given',
  'Sentence Completion',
  'Matching Sentence Endings',
  'Flow-chart Completion',
  'Short Answer Questions'
];

const LISTENING_TYPES = [
  'Note Completion I (Part 1)',
  'Form Completion',
  'Table Completion',
  'Multiple Choice I (one answer)',
  'Multiple Choice II (two answers)',
  'Matching',
  'Map / Diagram Labelling',
  'Flow-chart Completion',
  'Note Completion II (Part 4)',
  'Sentence Completion',
  'Short Answer Questions'
];
// Shown even with no answers yet (the last two Listening types only appear once practised).
const LISTENING_CORE = LISTENING_TYPES.slice(0, 9);

// ---- the classifier (plain ES5 so the browser copy can be identical) ----
function classifyKinds(document) {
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

// Part number for a breakdown row: from its part key ("part1", "Part 2", "3") or the question number.
function partOf(row, section) {
  const m = String(row?.part ?? '').match(/(\d+)/);
  if (m) return Number(m[1]);
  const q = Number(row?.q);
  if (!q) return null;
  return section === 'listening' ? Math.min(4, Math.ceil(q / 10)) : (q <= 13 ? 1 : q <= 26 ? 2 : 3);
}

function labelFor(kind, section, part) {
  if (section === 'listening') {
    switch (kind) {
      case 'notes': case 'summary': case 'fill':
        return part && part >= 3 ? 'Note Completion II (Part 4)' : 'Note Completion I (Part 1)';
      case 'form': return 'Form Completion';
      case 'table': return 'Table Completion';
      case 'mc1': case 'tfng': case 'ynng': return 'Multiple Choice I (one answer)';
      case 'mc2': return 'Multiple Choice II (two answers)';
      case 'matching': case 'headings': case 'paragraph': case 'endings': return 'Matching';
      case 'diagram': return 'Map / Diagram Labelling';
      case 'flow': return 'Flow-chart Completion';
      case 'sentence': return 'Sentence Completion';
      case 'short': return 'Short Answer Questions';
      default: return 'Other';
    }
  }
  switch (kind) {
    case 'notes': case 'form': return 'Note Completion';
    case 'tfng': return 'True / False / Not Given';
    case 'ynng': return 'Yes / No / Not Given';
    case 'paragraph': return 'Matching Paragraph Information';
    case 'headings': return 'Matching Headings';
    case 'summary': return 'Summary Completion';
    case 'mc1': return 'Multiple Choice I (one answer)';
    case 'mc2': return 'Multiple Choice II (two answers)';
    case 'matching': return 'Matching Features';
    case 'table': return 'Table Completion';
    case 'diagram': return 'Diagram Label Completion';
    case 'sentence': case 'fill': return 'Sentence Completion';
    case 'endings': return 'Matching Sentence Endings';
    case 'flow': return 'Flow-chart Completion';
    case 'short': return 'Short Answer Questions';
    default: return 'Other';
  }
}

// Old attempts were tagged with labels from the first classifier; map them to kinds.
const LEGACY = {
  'Table Completion': 'table', 'Flow-Chart Completion': 'flow', 'Flow-chart Completion': 'flow',
  'Matching Headings': 'headings', 'Plan/Map/Diagram Labeling': 'diagram', 'Diagram Label Completion': 'diagram',
  'Map / Diagram Labelling': 'diagram', 'Matching Paragraph Information': 'paragraph', 'Matching Sentence Endings': 'endings',
  'Yes/No Questions': 'ynng', 'Yes / No / Not Given': 'ynng', 'Identifying Information': 'tfng', 'True / False / Not Given': 'tfng',
  Matching: 'matching', 'Matching Features': 'matching', 'Summary Completion': 'summary', 'Form Completion': 'form',
  'Sentence Completion': 'sentence', 'Note Completion': 'notes', 'Note Completion I (Part 1)': 'notes', 'Note Completion II (Part 4)': 'notes',
  'Multiple Choice': 'mc1', 'Multiple Choice I (one answer)': 'mc1', 'Multiple Choice II (two answers)': 'mc2',
  'Short Answer Questions': 'short'
};
function legacyKind(row) {
  if (row?.qkind) return row.qkind;
  return LEGACY[row?.qtype] || null;
}

function classifyTestHtml(html) {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html);
  try { return classifyKinds(dom.window.document); } finally { dom.window.close(); }
}

module.exports = {
  CLASSIFIER_VERSION, READING_TYPES, LISTENING_TYPES, LISTENING_CORE,
  classifyKinds, classifyTestHtml, labelFor, partOf, legacyKind
};
