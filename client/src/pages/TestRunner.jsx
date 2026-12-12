import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2, Timer, Maximize2, Minimize2, Headphones, BookOpen, PenLine, FileText, AlertTriangle, Sparkles, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { analysisKit } from '../utils/analysisKit';
import AnswerReview from '../components/AnswerReview';
import { ListChecks } from 'lucide-react';
import { formatBand } from '../utils/band';
import { api } from '../api/client';
import { classifyKinds } from '../utils/questionTypes';
import AudioPlayer from '../components/AudioPlayer';
import { tagOriginalHighlights, captureHighlights, restoreHighlights } from '../utils/userHighlights';

// ---- Bridge scripts injected into the same-origin iframe after it loads ----
// These do NOT modify the uploaded test file; they monkey-patch the global
// functions the test file already defines, then postMessage the results
// back to this parent page. Nothing needs to change in the teacher's files.

// What the student did during a test (tab switches, screenshots, copying)
// survives a page reload, so reloading can't wipe it.
const INTEGRITY_KEY = id => `ielts_integrity_${id}`;
function freshIntegrity() { return { tab_switches: 0, away_seconds: 0, screenshot_attempts: 0, copy_attempts: 0, paste_count: 0, print_attempts: 0, events: [], t0: null }; }
function loadIntegrity(id) {
  try { const v = JSON.parse(localStorage.getItem(INTEGRITY_KEY(id)) || 'null'); if (v && typeof v === 'object') return { ...freshIntegrity(), ...v }; } catch { /* ignore */ }
  return freshIntegrity();
}
function saveIntegrity(id, v) { try { localStorage.setItem(INTEGRITY_KEY(id), JSON.stringify(v)); } catch { /* ignore */ } }
function clearIntegrity(id) { try { localStorage.removeItem(INTEGRITY_KEY(id)); } catch { /* ignore */ } }

export function readingListeningBridgeScript(kind, isMock) {
  // kind: 'listening' | 'academic' | 'general' — selects which official-style
  // raw-score (out of 40) -> band conversion table to use. IELTS itself
  // equates each individual test administration slightly differently and
  // doesn't publish one single fixed table, but these are the standard
  // conversion scales published by IDP/British Council prep materials and
  // used as the reference "official" scale for practice scoring. Listening
  // uses the same scale for both Academic and General Training; Reading does
  // not — General Training Reading is markedly more lenient than Academic
  // Reading at the same raw score, so it needs its own table.
  return `
(function(){
  var KIND = ${JSON.stringify(kind)};
  // Test files may declare PART_QS / ANSWERS with 'const' or 'let' at the top
  // level. Those do NOT attach to window (only 'var' and function declarations
  // do) — but since this script is injected as a real <script> tag into the
  // SAME document, it shares the page's top-level lexical scope, so the bare
  // identifiers ARE reachable directly. We try bare-identifier access first
  // and fall back to window.X for older files that used 'var'.
  function readGlobal(name) {
    try {
      // eslint-disable-next-line no-eval
      var v = eval('typeof ' + name + " !== 'undefined' ? " + name + ' : undefined');
      if (v !== undefined) return v;
    } catch (e) {}
    return window[name];
  }
  var BAND_TABLES = {
    listening: [
      [39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5],
      [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5],
      [6, 3], [4, 2.5]
    ],
    academic: [
      [39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5],
      [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5],
      [6, 3], [4, 2.5]
    ],
    general: [
      [40, 9], [39, 8.5], [37, 8], [36, 7.5], [34, 7], [32, 6.5],
      [30, 6], [27, 5.5], [23, 5], [19, 4.5], [15, 4], [12, 3.5],
      [9, 3]
    ]
  };
  var BAND_TABLE = BAND_TABLES[KIND] || BAND_TABLES.academic;
  function defaultEstimateBand(correct, total) {
    if (!total) return null;
    var scaled = Math.round((correct / total) * 40);
    for (var i = 0; i < BAND_TABLE.length; i++) {
      if (scaled >= BAND_TABLE[i][0]) return BAND_TABLE[i][1];
    }
    return 1;
  }
  // ---- Automatic question-type detection (utils/questionTypes.js) ----
  var classifyKinds = ${classifyKinds.toString()};
  function collect(){
    var total=0, correct=0, answered=0, breakdown=[];
    var partQs = readGlobal('PART_QS') || {};
    var answerKey = readGlobal('ANSWERS') || {};
    var section = KIND === 'listening' ? 'listening' : 'reading';
    var qKinds = {};
    try { qKinds = classifyKinds(document); } catch (e) {}
    var parts = Object.keys(partQs);
    parts.forEach(function(p){
      partQs[p].forEach(function(n){
        var ans = window.getUserAnswer(n);
        // Analysis Studio: an answer from the finished test that couldn't be
        // put back on the page (e.g. a drag-and-drop matching gap) is still
        // the student's answer — check it as given instead of marking it wrong.
        if ((ans === null || ans === undefined || ans === '') && typeof window.__anPendingGet === 'function') {
          var pend = window.__anPendingGet() || {};
          if (pend[n] !== undefined && pend[n] !== null && pend[n] !== '') ans = pend[n];
        }
        var hasAns = ans !== null && ans !== undefined && ans !== '';
        // Test files differ: some expose isCorrect(n, ans), others (like the
        // mock listening file) only have evaluate(n) returning {ok}.
        var ok = false;
        try {
          if (typeof window.isCorrect === 'function') ok = !!window.isCorrect(n, ans);
          else if (typeof window.evaluate === 'function') ok = !!window.evaluate(n).ok;
          else if (typeof window.matches === 'function') ok = !!window.matches(ans, answerKey[n] !== undefined ? answerKey[n] : answerKey['q'+n]);
        } catch (e) { ok = false; }
        if (hasAns) answered++;
        if (ok) correct++;
        total++;
        breakdown.push({part:p, q:n, answer:ans, correctAnswer: (answerKey['q'+n] !== undefined ? answerKey['q'+n] : answerKey[n]), correct: ok, qkind: qKinds[n] || null});
      });
    });
    // Prefer a test file's own estimateBand() if it defines one; otherwise
    // fall back to the built-in IELTS conversion table so every test always
    // gets a band, even if the uploaded file never implemented this itself.
    // The platform's own conversion table is authoritative: a test file's own
    // estimateBand() is ignored so every test is scored by the same chart.
    var b = defaultEstimateBand(correct, total);
    var band = (b === null || b === undefined || isNaN(b)) ? null : b;
    return { score_raw: correct, score_total: total, band_estimate: band, detail: { answered: answered, breakdown: breakdown } };
  }
  // Some files declare checkAnswers with let/const, so it isn't on window —
  // find it anyway so it can be wrapped like every other file.
  if (typeof window.checkAnswers !== 'function') {
    var lexical = readGlobal('checkAnswers');
    if (typeof lexical === 'function') window.checkAnswers = lexical;
  }
  // Files without checkAnswers grade in their own function — e.g. the
  // Inspera-style files: ✓ → confirm box → doSubmit() → results window.
  // Use that function as the grading step so submits are always caught.
  var GRADE_NAME = null;
  if (typeof window.checkAnswers !== 'function') {
    var CANDIDATES = ['doSubmit', 'submitTest', 'submitAnswers', 'finishTest', 'submitExam', 'handleSubmit', 'gradeTest', 'showResults'];
    for (var ci = 0; ci < CANDIDATES.length; ci++) {
      var fn = readGlobal(CANDIDATES[ci]);
      if (typeof fn === 'function') { GRADE_NAME = CANDIDATES[ci]; window.checkAnswers = fn; break; }
    }
  }
  if (typeof window.checkAnswers === 'function' && !window.__ieltsBridged) {
    window.__ieltsBridged = true;
    var original = window.checkAnswers;
    window.checkAnswers = function(){
      // Mock sections: hide the page FIRST (synchronously, so the browser
      // never paints anything), then still run the file's own checkAnswers()
      // so any state it sets up for grading exists, then grade and report.
      // The result is always posted, even if the original throws.
      if (window.__ieltsMock) {
        try { document.documentElement.style.visibility = 'hidden'; } catch (e) {}
        try { original.apply(this, arguments); } catch (e) { console.error('checkAnswers failed', e); }
        var mockResult;
        try { mockResult = collect(); } catch (e) { console.error('collect failed', e); mockResult = { score_raw: 0, score_total: 0, band_estimate: null, detail: { answered: 0, breakdown: [] } }; }
        window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: mockResult }, '*');
        return;
      }
      var r = original.apply(this, arguments);
      var result = collect();
      window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: result }, '*');
      return r;
    };
    // the file's own buttons call its function by name — point that name at the wrapper too
    if (GRADE_NAME) {
      try { window[GRADE_NAME] = window.checkAnswers; } catch (e) {}
      try { if (readGlobal(GRADE_NAME) !== window.checkAnswers) eval(GRADE_NAME + ' = window.checkAnswers'); } catch (e) {}
    }
  }
  // Grade without running the file's own submit (which may lock the inputs
  // or open its results window) — used by the Analysis Studio's Check button.
  window.__ieltsCheckOnly = function(){
    var result = collect();
    window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: result }, '*');
  };
  // ---- Full Mock: the test file must never show its own result ----
  // Many files wire their Submit button straight to their own grading code
  // when the page loads (addEventListener('click', checkAnswers)), so that
  // code would run and paint the score/answer key before the platform could
  // hide it. In a mock section every submit-like click is caught FIRST (capture
  // phase), the page is hidden, and the platform grades and submits instead;
  // buttons that would reveal answers do nothing.
  if (window.__ieltsMock && !window.__ieltsMockGuard) {
    window.__ieltsMockGuard = true;
    // let/const versions of checkAnswers that couldn't be put on window: rebind
    try { if (window.__ieltsBridged && readGlobal('checkAnswers') !== window.checkAnswers) eval('checkAnswers = window.checkAnswers'); } catch (e) {}
    var SUBMIT_RE = /(^|[^a-z])(submit|finish|end (the )?test|check (my |your |the )?answers?|get (my )?results?|show (my )?(results?|score)|see (my )?(results?|score)|mark (my )?answers?)([^a-z]|$)/i;
    var REVEAL_RE = /(^|[^a-z])(show|reveal|see|view) (the |all )?(correct )?(answers?|answer key|key|solutions?|explanations?)([^a-z]|$)/i;
    var mockSubmitted = false;
    function labelOf(el) {
      return String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim();
    }
    function mockSubmit() {
      if (mockSubmitted) return;
      mockSubmitted = true;
      try { document.documentElement.style.visibility = 'hidden'; } catch (e) {}
      if (window.__ieltsBridged && typeof window.checkAnswers === 'function') { window.checkAnswers(); return; }
      var r;
      try { r = collect(); } catch (e) { r = { score_raw: 0, score_total: 0, band_estimate: null, detail: { answered: 0, breakdown: [] } }; }
      window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: r }, '*');
    }
    window.__ieltsMockSubmit = mockSubmit;
    function intercept(ev) {
      var t = ev.target;
      var el = t && t.closest ? t.closest('button, input[type="submit"], input[type="button"], a, [role="button"], [onclick]') : null;
      if (!el) return;
      var label = labelOf(el);
      if (REVEAL_RE.test(label) || /^check( it| this)?$/i.test(label)) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
      var isSubmit = SUBMIT_RE.test(label) || (el.tagName === 'INPUT' && el.type === 'submit');
      if (!isSubmit || label.length > 40) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (mockSubmitted) return;
      var sure = true;
      try { sure = window.confirm('Submit this section? You can’t change your answers afterwards.'); } catch (e) {}
      if (sure) mockSubmit();
    }
    // capture on window runs before any listener the file attached itself
    window.addEventListener('click', intercept, true);
    window.addEventListener('submit', function (ev) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (!mockSubmitted && window.confirm('Submit this section? You can’t change your answers afterwards.')) mockSubmit();
    }, true);
  }

  // Exposed so the parent page can force a submit when the countdown timer
  // hits zero, even if the student never clicked the test's own submit button.
  window.__ieltsForceSubmit = function(){
    if (typeof window.checkAnswers === 'function') {
      window.checkAnswers();
    } else {
      var result = collect();
      window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: result }, '*');
    }
  };

  // ---- Draft autosave ----
  // Sends the student's current (not-yet-submitted) answers up to the parent
  // page, which stashes them in localStorage. This is what lets a reload or
  // a dropped connection resume mid-test instead of losing everything —
  // fires on every input/change, on any click (covers custom drag/drop or
  // chip-style answer UIs that don't emit input events), and on a slow
  // interval as a backstop.
  function collectDraft(){
    var draft = {};
    try {
      var partQs = readGlobal('PART_QS') || {};
      Object.keys(partQs).forEach(function(p){
        partQs[p].forEach(function(n){
          var ans = window.getUserAnswer ? window.getUserAnswer(n) : null;
          if (ans !== null && ans !== undefined && ans !== '') draft[n] = ans;
        });
      });
    } catch (e) {}
    return draft;
  }
  var autosaveTimer = null;
  function scheduleAutosave(){
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function(){
      window.parent.postMessage({ source: 'ielts-bridge', kind: 'draft', answers: collectDraft() }, '*');
    }, 600);
  }
  document.addEventListener('input', scheduleAutosave, true);
  document.addEventListener('change', scheduleAutosave, true);
  document.addEventListener('click', scheduleAutosave, true);
  setInterval(scheduleAutosave, 15000);
})();
`;
}

// Injected once, right after the bridge script, ONLY when a saved draft
// exists for this test — repopulates the student's in-progress answers
// (from localStorage, round-tripped through the parent) without touching
// grading in any way: no checkAnswers() call, no correctness reveal, just
// the raw values put back where the student left them.
export function draftRestoreScript(prevAnswersJson) {
  return `
(function(prev){
  function setAnswer(q, val){
    if (val === null || val === undefined) return;
    var inp = document.getElementById('q'+q);
    if (inp && inp.tagName === 'INPUT') { inp.value = val; return; }
    var radios = document.querySelectorAll('input[name="q'+q+'"]');
    if (radios.length) { radios.forEach(function(r){ r.checked = (r.value === val); }); return; }
    var slot = document.getElementById('slot'+q);
    if (slot) {
      slot.textContent = val;
      slot.classList.add('filled');
      slot.dataset.usedChip = val;
    }
  }
  Object.keys(prev).forEach(function(q){ setAnswer(q, prev[q]); });
  if (typeof window.updateAllCounts === 'function') window.updateAllCounts();
  if (typeof window.refreshQNav === 'function') window.refreshQNav();
})(${prevAnswersJson});
`;
}

function writingBridgeScript() {
  return `
(function(){
  function readGlobal(name) {
    try {
      var v = eval('typeof ' + name + " !== 'undefined' ? " + name + ' : undefined');
      if (v !== undefined) return v;
    } catch (e) {}
    return window[name];
  }
  if (typeof window.displayResults === 'function' && !window.__ieltsBridged) {
    window.__ieltsBridged = true;
    var original = window.displayResults;
    window.displayResults = function(scores1, scores2, overallBand){
      var r = original.apply(this, arguments);
      var partData = readGlobal('partData');
      var detail = {
        part1: { text: (partData && partData[1] && partData[1].content) || '', wordCount: partData && partData[1] ? partData[1].wordCount : 0, scores: scores1 },
        part2: { text: (partData && partData[2] && partData[2].content) || '', wordCount: partData && partData[2] ? partData[2].wordCount : 0, scores: scores2 }
      };
      window.parent.postMessage({ source: 'ielts-bridge', kind: 'result', result: { band_estimate: overallBand, detail: detail } }, '*');
      return r;
    };
  }
  window.__ieltsForceSubmit = function(){
    if (typeof window.displayResults === 'function') {
      // Legacy writing HTML files own their submit flow; nothing generic we
      // can force here beyond hoping the file exposes its own timeout hook.
      if (typeof window.forceSubmit === 'function') window.forceSubmit();
    }
  };
})();
`;
}

// For "Analyze" review of reading/listening: repopulate the student's saved
// answers into the DOM, then trigger the file's own checkAnswers(), which
// reveals its built-in evidence highlighting for us — for free.
function reviewReplayScript(prevAnswersJson) {
  return `
(function(prev){
  function setAnswer(q, val){
    if (val === null || val === undefined) return;
    var inp = document.getElementById('q'+q);
    if (inp && inp.tagName === 'INPUT') { inp.value = val; return; }
    var radios = document.querySelectorAll('input[name="q'+q+'"]');
    if (radios.length) { radios.forEach(function(r){ r.checked = (r.value === val); }); return; }
    var slot = document.getElementById('slot'+q);
    if (slot) {
      slot.textContent = val;
      slot.classList.add('filled');
      slot.dataset.usedChip = val;
    }
  }
  Object.keys(prev).forEach(function(q){ setAnswer(q, prev[q]); });
  if (typeof window.updateAllCounts === 'function') window.updateAllCounts();
  if (typeof window.refreshQNav === 'function') window.refreshQNav();
  setTimeout(function(){ if (typeof window.checkAnswers === 'function') window.checkAnswers(); }, 50);
})(${prevAnswersJson});
`;
}

// ---- Side-panel detection (e.g. Gemini in Chrome) ----
// A browser side panel sits INSIDE the browser window, so the page's viewport
// (innerWidth) becomes much narrower than the window itself (outerWidth).
// This needs no "before" baseline, so it also catches a panel that was
// already open when the section started. Ratio < 0.72 leaves room for normal
// browser zoom (up to ~140%) without false alarms.
function sidePanelOpen() {
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return false;
  const ow = window.outerWidth, iw = window.innerWidth;
  if (!ow || !iw) return false;
  return iw / ow < 0.72;
}

// ---- Mock-sequence queue helpers ----
// When a student starts a "Full Mock" from Mock Center, we stash the ordered
// list of {id, type, title} sections in sessionStorage. Each time a section
// is submitted, we pop it off the queue and jump straight to the next one —
// no results shown in between, since the whole point of a mock is that the
// student finds out their score at the very end.
function queueKey(mockId) { return `mockQueue_${mockId}`; }
function readQueue(mockId) {
  try { return JSON.parse(sessionStorage.getItem(queueKey(mockId)) || 'null'); } catch { return null; }
}
function writeQueue(mockId, queue) {
  try { sessionStorage.setItem(queueKey(mockId), JSON.stringify(queue)); } catch {}
}
function clearQueue(mockId) {
  try { sessionStorage.removeItem(queueKey(mockId)); } catch {}
}

// ---- In-progress answer drafts (survive a reload or a lost connection) ----
// Reading/listening: the student's answers live inside the uploaded test
// file's own DOM/JS, not in React state, so they're mirrored out to
// localStorage via the bridge script's autosave postMessage (see
// readingListeningBridgeScript / draftRestoreScript above) and read back in
// here as a plain q -> answer map, keyed by test id.
// Writing: task text already lives in React state, so it's saved directly.
// Either kind of draft is cleared the moment that attempt is submitted, so a
// later, fresh attempt at the same test never starts pre-filled with old
// answers — this is only for resuming a session that got interrupted.
function draftKey(testId) { return `ielts_draft_${testId}`; }
function readDraft(testId) {
  try { return JSON.parse(localStorage.getItem(draftKey(testId)) || 'null'); } catch { return null; }
}
function writeDraft(testId, answers) {
  try { localStorage.setItem(draftKey(testId), JSON.stringify(answers || {})); } catch {}
}
function clearDraft(testId) {
  try { localStorage.removeItem(draftKey(testId)); } catch {}
}

function writingDraftKey(testId) { return `ielts_draft_writing_${testId}`; }
function readWritingDraft(testId) {
  try { return JSON.parse(localStorage.getItem(writingDraftKey(testId)) || 'null'); } catch { return null; }
}
function writeWritingDraft(testId, data) {
  try { localStorage.setItem(writingDraftKey(testId), JSON.stringify(data)); } catch {}
}
function clearWritingDraft(testId) {
  try { localStorage.removeItem(writingDraftKey(testId)); } catch {}
}

// ---- Listening audio position (survives a reload mid-recording) ----
// The recording has no pause/seek controls, so the only thing worth saving
// is "how far had it gotten" — restored as a one-time seek once the audio's
// metadata is available, then playback continues normally from there.
function audioPosKey(testId) { return `ielts_audio_pos_${testId}`; }
function readAudioPos(testId) {
  try {
    const v = parseFloat(localStorage.getItem(audioPosKey(testId)));
    return isNaN(v) ? null : v;
  } catch { return null; }
}
function writeAudioPos(testId, seconds) {
  try { localStorage.setItem(audioPosKey(testId), String(seconds)); } catch {}
}
function clearAudioPos(testId) {
  try { localStorage.removeItem(audioPosKey(testId)); } catch {}
}

// ---- Countdown timer (survives a reload) ----
// Without this, a reload silently reset the clock back to the full section
// duration — effectively free extra time. Saved on every tick and restored
// on mount instead of always starting from meta.duration_minutes.
function timerKey(testId) { return `ielts_timer_${testId}`; }
function readTimer(testId) {
  try {
    const v = parseInt(localStorage.getItem(timerKey(testId)), 10);
    return isNaN(v) ? null : v;
  } catch { return null; }
}
function writeTimer(testId, seconds) {
  try { localStorage.setItem(timerKey(testId), String(seconds)); } catch {}
}
function clearTimer(testId) {
  try { localStorage.removeItem(timerKey(testId)); } catch {}
}

// ---- Google Drive audio link support ----
// A Drive "share" link (e.g. https://drive.google.com/file/d/FILE_ID/view)
// isn't a playable media URL — the file bytes live behind Drive's UI, not a
// direct stream. Drive's own /preview embed *does* know how to stream it
// (including permission checks), so for Drive links we embed that instead of
// using a plain <audio> tag. Any other hosting (S3, direct .mp3 link, etc.)
// keeps working exactly as before via a normal <audio> element.
export function extractDriveFileId(url) {
  if (!url) return null;
  let m = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (m) return m[1];
  m = url.match(/[?&]id=([^&#]+)/);
  if (m) return m[1];
  return null;
}
export function isGoogleDriveUrl(url) {
  return !!url && /drive\.google\.com|docs\.google\.com/.test(url);
}

function countWords(s) {
  return ((s || '').trim().match(/\S+/g) || []).length;
}

function formatTime(totalSeconds) {
  if (totalSeconds == null) return '';
  const s = Math.max(0, totalSeconds);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

// Wrapper that gives every section its own fresh TestRunner instance. Moving
// from Listening -> Reading -> Writing only changes the URL params, so React
// used to REUSE one component instance across sections, carrying over stale
// state (submittedRef, the old countdown value, injectedRef, the old iframe,
// the "submitting" mask...). That is what left a submitted/auto-submitted
// section stuck instead of moving on. Keying by section forces a clean mount.
// Fullscreen lives here (not in the keyed child) so advancing never exits it.
export default function TestRunner({ reviewMode = false }) {
  const { type, testId, attemptId } = useParams();
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => { document.fullscreenElement && document.exitFullscreen?.(); };
  }, []);
  return <TestRunnerInner key={`${type}-${testId}-${attemptId || ''}-${reviewMode ? 'r' : 't'}`} reviewMode={reviewMode} />;
}

function TestRunnerInner({ reviewMode = false }) {
  const { type, testId, attemptId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const mockId = searchParams.get('mock');
  const seq = searchParams.get('seq') === '1'; // part of an auto-advancing full-mock run
  // Redo of an already-taken practice test: free practice with audio controls
  // and no time limit. Nothing is saved — no attempt, no draft, no analytics.
  const redo = !reviewMode && !mockId && (type === 'reading' || type === 'listening') && searchParams.get('redo') === '1';
  const redoFrom = searchParams.get('from');
  const iframeRef = useRef(null);
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState('');
  const [metaErrCode, setMetaErrCode] = useState(null);
  const { isGuest } = useAuth();
  const [reviewAttempt, setReviewAttempt] = useState(null);
  const [reviewPanel, setReviewPanel] = useState(() => typeof window === 'undefined' || window.innerWidth > 900);
  const [reviewMarks, setReviewMarks] = useState(true);
  const [reviewOnlyWrong, setReviewOnlyWrong] = useState(false);
  const reviewRows = reviewAttempt?.detail_json?.breakdown || null;
  const postKit = useCallback((msg) => {
    try { iframeRef.current?.contentWindow?.postMessage({ source: 'ielts-analysis-parent', ...msg }, '*'); } catch { /* ignore */ }
  }, []);
  const [result, setResult] = useState(null);
  const [savedAttemptId, setSavedAttemptId] = useState(null);
  const [iframeReady, setIframeReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [timeLeft, setTimeLeft] = useState(null); // seconds, null = no limit / not started
  const [masked, setMasked] = useState(false); // instantly covers the iframe the moment a mock section is submitted
  const [submitError, setSubmitError] = useState(null); // set if saving the attempt to the server fails
  const [autoReason, setAutoReason] = useState(null); // set if the section was auto-submitted because the student left the test window
  // Reading/Listening PRACTICE has no auto-submit: leaving the page is only
  // counted and reported to the teacher. Mocks (and writing) stay strict,
  // and mocks also try to stop screenshots and copying.
  const practiceRL = !mockId && (type === 'reading' || type === 'listening');
  const integrityRef = useRef(freshIntegrity());
  const awaySinceRef = useRef(null);
  const autoReasonRef = useRef(null);
  const [leftNotice, setLeftNotice] = useState(0);   // practice: shown after coming back
  const [shield, setShield] = useState(false);       // mock: black screen on a screenshot attempt
  const forceSubmitRef = useRef(null); // always points at the latest forceSubmit (avoids stale answers in event listeners)
  const pendingSubmitRef = useRef(null); // { payload, rForDisplay } — lets the Retry button resend the exact same submission
  const injectedRef = useRef(false);
  const hlSnapRef = useRef([]); // last copy of the student's highlights (in case the file's submit wipes them)
  const submittedRef = useRef(false);
  const startedAt = useRef(new Date().toISOString());

  // Every section shows a "ready?" confirmation before it actually loads —
  // the timer, any audio, and the test content itself only start once the
  // student actively confirms. Applies the same way whether the section is
  // part of a Full Mock or opened directly as standalone practice, and for
  // every type (listening, reading, writing) — nothing starts by accident.
  const gateActive = !redo;
  const [ready, setReady] = useState(!gateActive);

  // Writing (native, non-HTML) task state
  const [activeTask, setActiveTask] = useState('task1');
  const [task1Text, setTask1Text] = useState('');
  const [task2Text, setTask2Text] = useState('');

  const isNativeWriting = type === 'writing' && !!(meta && meta.writing_tasks);
  const needsTask1 = isNativeWriting && (meta.writing_tasks === 'task1' || meta.writing_tasks === 'both');
  const needsTask2 = isNativeWriting && (meta.writing_tasks === 'task2' || meta.writing_tasks === 'both');
  const contentReady = ready && (isNativeWriting ? !!meta : iframeReady);

  function confirmReady() {
    document.documentElement.requestFullscreen?.().catch(() => {});
    setReady(true);
  }

  // Fullscreen is requested once, when the runner first mounts — not on every
  // section change. Re-requesting fullscreen on each auto-advance inside a
  // mock (no fresh user click/gesture) can be silently rejected by the
  // browser, so we only exit it when the runner truly unmounts. A manual
  // toggle button below lets the student re-enter fullscreen any time
  // (e.g. if the browser blocked the automatic request, or they backed out).
  useEffect(() => {
    function onFsChange() { setIsFullscreen(!!document.fullscreenElement); }
    document.addEventListener('fullscreenchange', onFsChange);
    onFsChange();
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  // Per-section state resets whenever we move to a new test (either the
  // student navigated manually, or a mock auto-advanced to the next section).
  useEffect(() => {
    setMetaError(''); setMetaErrCode(null);
    api.testMeta(testId).then(setMeta).catch(e => { setMetaErrCode(e.code || null); setMetaError(e.message || 'This test could not be opened.'); });
    setResult(null);
    setSavedAttemptId(null);
    setReviewAttempt(null);
    setIframeReady(false);
    setTimeLeft(null);
    setActiveTask('task1');
    setTask1Text('');
    setTask2Text('');
    injectedRef.current = false;
    submittedRef.current = false;
    startedAt.current = new Date().toISOString();
    setReady(false);
    setMasked(false);
    setSubmitError(null);
    setAutoReason(null);
    autoReasonRef.current = null;
    integrityRef.current = (reviewMode || redo) ? freshIntegrity() : loadIntegrity(testId);
    awaySinceRef.current = null;
    setLeftNotice(0);
    setShield(false);
    pendingSubmitRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId]);

  // Restore any saved writing draft for this test (runs after the reset
  // effect above, since it's declared later — so the blank-slate reset
  // always happens first, then this fills it back in if there's a draft).
  useEffect(() => {
    if (reviewMode || type !== 'writing') return;
    const draft = readWritingDraft(testId);
    if (!draft) return;
    if (draft.task1Text) setTask1Text(draft.task1Text);
    if (draft.task2Text) setTask2Text(draft.task2Text);
    if (draft.activeTask) setActiveTask(draft.activeTask);
  }, [testId, type, reviewMode]);

  // Autosave writing drafts as the student types, debounced so it's not
  // writing to localStorage on every keystroke.
  useEffect(() => {
    if (reviewMode || type !== 'writing') return;
    const id = setTimeout(() => {
      writeWritingDraft(testId, { task1Text, task2Text, activeTask });
    }, 600);
    return () => clearTimeout(id);
  }, [testId, type, reviewMode, task1Text, task2Text, activeTask]);

  useEffect(() => {
    if (meta && needsTask2 && !needsTask1) setActiveTask('task2');
  }, [meta, needsTask1, needsTask2]);

  useEffect(() => {
    if (reviewMode && attemptId) {
      api.getAttempt(attemptId).then(setReviewAttempt).catch(err => console.error('Could not load attempt', err));
    }
  }, [reviewMode, attemptId]);

  // Moves on to the section after the one just submitted. Works from the
  // stored queue when present (finding the CURRENT test in it rather than
  // assuming it is the head), and rebuilds the order from the server if the
  // queue is gone (new tab, cleared session storage) so a student is never
  // dumped onto the results page — or left stuck — after Listening/Reading.
  async function advanceMockSequence() {
    let queue = readQueue(mockId);
    if (!Array.isArray(queue) || !queue.some(q => String(q.id) === String(testId))) {
      try {
        const mocks = await api.listMocks();
        const mock = (mocks || []).find(m => String(m.id) === String(mockId));
        if (mock) {
          const order = ['listening', 'reading', 'writing'];
          const inOrder = order.map(t => mock.tests.find(x => x.type === t)).filter(Boolean);
          const rest = mock.tests.filter(t => !order.includes(t.type));
          queue = [...inOrder, ...rest].map(t => ({ id: t.id, type: t.type, title: t.title }));
        }
      } catch (err) { console.error('Could not rebuild mock order', err); }
    }
    queue = Array.isArray(queue) ? queue : [];
    const idx = queue.findIndex(q => String(q.id) === String(testId));
    const rest = idx >= 0 ? queue.slice(idx + 1) : [];
    if (rest.length > 0) {
      writeQueue(mockId, rest);
      navigate(`/practice/${rest[0].type}/${rest[0].id}?mock=${mockId}&seq=1`, { replace: true });
    } else {
      clearQueue(mockId);
      navigate(`/mock/results/${mockId}`, { replace: true });
    }
  }

  // Sends the attempt to the server and, on success, clears the local
  // drafts and moves the student on (either revealing the result, or
  // advancing/exiting a mock). On failure — network blip, expired session,
  // server error — it shows a retry screen instead of leaving the student
  // stuck forever behind the "Submitting…" mask with no way forward.
  function trySubmitAttempt(payload, rForDisplay) {
    if (!pendingSubmitRef.current && payload && !redo) {
      // what the teacher sees next to the result
      if (awaySinceRef.current) {
        integrityRef.current.away_seconds += Math.round((Date.now() - awaySinceRef.current) / 1000);
        awaySinceRef.current = null;
      }
      const { t0, ...integ } = integrityRef.current;   // eslint-disable-line no-unused-vars
      // the text the student highlighted, so Review can show it again
      let highlights = [];
      try { const d = iframeRef.current?.contentDocument; if (d) highlights = captureHighlights(d); } catch (err) { console.warn('[highlights] capture failed', err); }
      if (!highlights.length) highlights = hlSnapRef.current || [];
      payload = { ...payload, detail: { ...(payload.detail || {}), ...(highlights.length ? { highlights } : {}), integrity: {
        ...integ,
        mode: practiceRL ? 'practice' : 'strict',
        auto_submitted: autoReasonRef.current || null
      } } };
    }
    pendingSubmitRef.current = { payload, rForDisplay };
    setSubmitError(null);
    api.submitAttempt(payload).then(saved => {
      clearDraft(testId);
      clearIntegrity(testId);
      clearAudioPos(testId);
      clearTimer(testId);
      if (mockId) {
        // Any attempt tied to a mock — sequenced or opened as a single
        // section from Mock Center — never reveals its score locally.
        // Sequenced runs move straight to the next section; a lone section
        // just goes back to Mock Center, which shows "awaiting review".
        if (seq) advanceMockSequence();
        else navigate('/mock', { replace: true });
      } else {
        setResult(rForDisplay);
        setSavedAttemptId(saved.id);
      }
    }).catch(err => {
      console.error('Could not submit attempt', err);
      const msg = err?.message || '';
      if (mockId && /already submitted/i.test(msg)) {
        // The submission actually went through earlier (e.g. the response
        // was lost to a network blip even though the server saved it) — a
        // resend will just 409 forever. Treat this as success and move on
        // instead of trapping the student in a retry loop.
        clearDraft(testId);
        clearAudioPos(testId);
        clearTimer(testId);
        if (seq) advanceMockSequence();
        else navigate('/mock', { replace: true });
        return;
      }
      setSubmitError(msg || 'Could not save your answers. Check your connection and try again.');
    });
  }

  function retrySubmit() {
    const pending = pendingSubmitRef.current;
    if (!pending) return;
    if (pending.isWriting) {
      trySubmitAttemptWriting(pending.payload, pending.rForDisplay);
    } else {
      trySubmitAttempt(pending.payload, pending.rForDisplay);
    }
  }

  useEffect(() => {
    function handleMessage(e) {
      if (!e.data || e.data.source !== 'ielts-bridge') return;

      // Autosave: the bridge script sends the student's current, not-yet-
      // submitted answers periodically so a reload or dropped connection can
      // pick back up where they left off. Ignored once already submitted, or
      // in review mode where nothing should be written back to the draft.
      if (e.data.kind === 'draft') {
        if (!reviewMode && !redo && !submittedRef.current) writeDraft(testId, e.data.answers);
        return;
      }
      if (e.data.kind !== 'result') return;

      if (reviewMode) return; // already-graded attempt, don't resave
      if (submittedRef.current) return; // guard against a double submit (manual + timeout racing)
      submittedRef.current = true;
      if (redo) { setResult(e.data.result); return; } // redo: show the score, save nothing
      // Some uploaded test files open their own "results" modal and reveal
      // the correct answers the instant checkAnswers() runs — before this
      // handler even fires. For a mock section, that must never be visible,
      // so we hide the iframe FIRST, synchronously, direct on the DOM node
      // (not just via React state, which would wait a render cycle) — then
      // everything else (saving, advancing) happens behind that cover.
      if (mockId && iframeRef.current) {
        iframeRef.current.style.visibility = 'hidden';
      }
      if (mockId) setMasked(true);
      const r = e.data.result;
      trySubmitAttempt({
        test_id: Number(testId),
        test_type: type,
        score_raw: r.score_raw,
        score_total: r.score_total,
        band_estimate: r.band_estimate,
        detail: r.detail,
        started_at: startedAt.current,
        mock_id: mockId ? Number(mockId) : null
      }, r);
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [type, testId, reviewMode, mockId, seq, redo]);

  function handleIframeLoad() {
    injectedRef.current = false;
    setIframeReady(true);
  }

  // Injection is driven by an effect (not solely the iframe's onLoad) so it
  // reliably fires once BOTH the iframe has loaded AND (in review mode) the
  // saved attempt has been fetched — whichever finishes last. Previously this
  // only ran from onLoad, so if the attempt fetch was still in flight when
  // the iframe finished loading, the answer-replay silently never happened.
  useEffect(() => {
    if (isNativeWriting) return; // no iframe to inject into
    if (!iframeReady || injectedRef.current) return;
    if (reviewMode && type !== 'writing' && !reviewAttempt) return; // wait for attempt data
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      const script = win.document.createElement('script');
      const bandKind = type === 'listening' ? 'listening' : (meta?.reading_variant === 'general' ? 'general' : 'academic');
      script.textContent = type === 'writing' ? writingBridgeScript() : ((mockId && !reviewMode ? 'window.__ieltsMock = true;\n' : '') + readingListeningBridgeScript(bandKind));
      win.document.body.appendChild(script);
      if (type !== 'writing') tagOriginalHighlights(win.document);

      if (reviewMode && reviewAttempt && type !== 'writing') {
        // detail_json comes back from the API already parsed (Postgres JSONB
        // is auto-parsed by the pg driver) — it's an object, not a string.
        // JSON.parse-ing it here used to throw and silently kill the replay.
        // Put the student's own answers back with the Analysis Studio kit (it
        // copes with selects, radios, drag-and-drop gaps…), then mark each one
        // right or wrong on the page — the file's own checkAnswers() isn't run,
        // because many files overwrite the gaps with the correct answers.
        if ((reviewAttempt.detail_json || {}).breakdown?.length) {
          const kit = win.document.createElement('script');
          kit.textContent = `(${analysisKit.toString()})();`;
          win.document.body.appendChild(kit);
        } else {
          const answersMap = {};
          const replay = win.document.createElement('script');
          replay.textContent = reviewReplayScript(JSON.stringify(answersMap));
          win.document.body.appendChild(replay);
        }
      } else if (!reviewMode && !redo && type !== 'writing') {
        // A fresh (not-yet-submitted) attempt: if this test has an unsaved
        // draft from an earlier session that got interrupted (reload, lost
        // connection, browser closed), silently put those answers back —
        // no correctness reveal, the student just picks up where they left off.
        const draft = readDraft(testId);
        if (draft && Object.keys(draft).length) {
          const restore = win.document.createElement('script');
          restore.textContent = draftRestoreScript(JSON.stringify(draft));
          win.document.body.appendChild(restore);
        }
      }
      injectedRef.current = true;
    } catch (err) {
      console.error('Could not inject bridge script', err);
    }
  }, [iframeReady, reviewMode, reviewAttempt, type, isNativeWriting]);

  // While the test is open, keep a copy of the student's highlights every few
  // seconds (some files clear the page when their own submit runs).
  useEffect(() => {
    if (reviewMode || redo || type === 'writing' || !iframeReady) return;
    const id = setInterval(() => {
      if (submittedRef.current) return;
      try { const d = iframeRef.current?.contentDocument; if (d) hlSnapRef.current = captureHighlights(d); } catch { /* cross-origin or reloading */ }
    }, 4000);
    return () => clearInterval(id);
  }, [reviewMode, redo, type, iframeReady]);

  // Review: put the student's saved highlights back on the passage / transcript.
  const savedHighlights = reviewAttempt?.detail_json?.highlights;
  useEffect(() => {
    if (!reviewMode || !iframeReady || !Array.isArray(savedHighlights) || !savedHighlights.length) return;
    const t = setTimeout(() => {
      try {
        const d = iframeRef.current?.contentDocument;
        const n = d ? restoreHighlights(d, savedHighlights) : 0;
        if (n < savedHighlights.length) console.info(`[highlights] restored ${n} of ${savedHighlights.length}`);
      } catch (err) { console.warn('[highlights] restore failed', err); }
    }, 1800);
    return () => clearTimeout(t);
  }, [reviewMode, iframeReady, savedHighlights]);

  // Review: when the kit inside the test is ready, put the answers back and
  // show ✓ / ✗ (a moment later, once the answers are on the page).
  const [kitUp, setKitUp] = useState(false);
  useEffect(() => {
    if (!reviewMode || !reviewRows) return;
    function onMsg(e) {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const d = e.data || {};
      if (d.source !== 'ielts-analysis') return;
      if (d.kind === 'ready') {
        const ans = {};
        reviewRows.forEach(r => { if (r.answer != null && r.answer !== '') ans[r.q] = r.answer; });
        postKit({ cmd: 'answers', answers: ans });
        setKitUp(true);
      } else if (d.kind === 'results-cleared') setReviewMarks(false);
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [reviewMode, reviewRows, postKit]);
  useEffect(() => {
    if (!kitUp || !reviewRows) return;
    const t = setTimeout(() => postKit({ cmd: 'results', rows: reviewMarks ? reviewRows : [] }), 1200);
    return () => clearTimeout(t);
  }, [kitUp, reviewRows, reviewMarks, postKit]);

  // ---- Countdown timer (reading, listening, and native writing) ----
  // Starts once the test content is actually ready to interact with, counts
  // down every second, and force-submits whatever the student has done so
  // far the instant it hits zero — visible to the student the whole time.
  useEffect(() => {
    if (reviewMode || redo || !meta || !meta.duration_minutes || !contentReady) return;
    setTimeLeft(prev => {
      if (prev !== null) return prev;
      const saved = readTimer(testId);
      return saved !== null ? saved : meta.duration_minutes * 60;
    });
  }, [reviewMode, meta, contentReady, testId]);

  useEffect(() => {
    if (reviewMode || timeLeft === null) return;
    // Once submitted, stop persisting the countdown — otherwise a late tick
    // re-creates the key right after clearTimer() and the next attempt
    // starts with leftover (or zero) time.
    if (submittedRef.current) return;
    writeTimer(testId, timeLeft);
    if (timeLeft <= 0) {
      if (!submittedRef.current) forceSubmit();
      return;
    }
    const id = setTimeout(() => setTimeLeft(t => (t === null ? null : t - 1)), 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft, reviewMode, testId]);

  function forceSubmit() {
    if (submittedRef.current) return;
    if (isNativeWriting) {
      submitWriting();
    } else {
      const win = iframeRef.current?.contentWindow;
      try { win && typeof win.__ieltsForceSubmit === 'function' && win.__ieltsForceSubmit(); } catch (err) { /* noop */ }
    }
  }

  forceSubmitRef.current = forceSubmit;

  // ---- Test integrity monitor ----
  // Practice (Reading/Listening): nothing is blocked or auto-submitted — every
  // time the student leaves the test, takes a screenshot, copies or pastes
  // text is counted and shown to the teacher with the result.
  // Mocks (and writing): leaving the test auto-submits (as before); in mocks
  // screenshots, printing and copying are also blocked, and everything is
  // reported too.
  //
  // Why polling: when the cursor is inside the test (an iframe), the page
  // gets NO blur/focus events on Alt+Tab, so events alone miss app switches.
  // document.hidden + document.hasFocus() checked a few times a second is
  // reliable in every case (hasFocus stays true while the iframe has focus).
  useEffect(() => {
    if (reviewMode || redo || !contentReady) return;
    const strict = !practiceRL;
    const isMock = !!mockId;
    const I = integrityRef.current;
    if (!I.t0) I.t0 = Date.now();
    let armed = false;
    let baseWidth = window.innerWidth;
    // grace period so the fullscreen switch / iframe load can't count
    const armTimer = setTimeout(() => { armed = true; baseWidth = window.innerWidth; }, 2000);
    let shotKeyAt = 0, lastShot = 0, shieldTimer = null, awayKind = null;
    const save = () => saveIntegrity(testId, I);
    const sec = () => Math.round((Date.now() - I.t0) / 1000);
    function log(type, extra) {
      I.events = I.events || [];
      if (I.events.length < 200) I.events.push({ at: sec(), type, ...(extra || {}) });
      save();
    }
    function shieldOn() {
      if (!isMock) return;
      setShield(true);
      clearTimeout(shieldTimer);
      shieldTimer = setTimeout(() => setShield(false), 2500);
    }
    function shot(how) {
      if (submittedRef.current) return;
      if (Date.now() - lastShot > 1500) { I.screenshot_attempts += 1; log('screenshot', { how }); }
      lastShot = Date.now();
      if (isMock) {
        shieldOn();
        try { navigator.clipboard?.writeText('Screenshots are not allowed during the mock test.').catch(() => {}); } catch { /* not allowed */ }
      }
    }
    function trip(reason) {
      if (!armed || submittedRef.current || !strict) return;
      setAutoReason(reason);
      autoReasonRef.current = reason;
      log('auto_submit', { reason });
      forceSubmitRef.current && forceSubmitRef.current();
    }

    // --- presence (tab / window / app switches) ---
    function check() {
      if (!armed || submittedRef.current) return;
      const gone = document.hidden || !document.hasFocus();
      if (gone && !awayKind) {
        if (Date.now() - shotKeyAt < 2500) {
          // a screen-capture tool took focus right after a screenshot key
          awayKind = 'shot';
          shot('screen-capture tool');
          trip('You tried to take a screenshot.');
          return;
        }
        awayKind = 'left';
        if (strict) { trip(document.hidden ? 'You switched to another tab or minimised the window.' : 'You switched to another window or application.'); return; }
        I.tab_switches += 1;
        awaySinceRef.current = Date.now();
        log('left', { how: document.hidden ? 'tab' : 'window' });
      } else if (!gone && awayKind) {
        if (awayKind === 'left' && awaySinceRef.current) {
          const secs = Math.max(1, Math.round((Date.now() - awaySinceRef.current) / 1000));
          I.away_seconds += secs;
          const last = [...(I.events || [])].reverse().find(e => e.type === 'left' && e.secs == null);
          if (last) last.secs = secs;
          awaySinceRef.current = null;
          save();
          setLeftNotice(I.tab_switches);
        }
        awayKind = null;
      }
    }
    const poll = setInterval(check, 400);
    const soon = () => setTimeout(check, 120);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('blur', soon);
    window.addEventListener('focus', soon);

    // --- keys, copy, paste, drag: on the page AND inside the test frame ---
    function onKey(e) {
      if (!armed || submittedRef.current) return;
      const k = (e.key || '').toLowerCase();
      if (k === 'printscreen' || e.keyCode === 44) {
        shotKeyAt = Date.now();
        if (isMock) e.preventDefault();
        shot('Print Screen key');
        return;
      }
      const meta = e.metaKey || k === 'meta' || k === 'os';
      if (e.type === 'keydown' && meta && e.shiftKey) {
        // Win+Shift+S (Snipping Tool) / Cmd+Shift+3,4,5 (Mac): the OS usually
        // swallows the last key, so react to Cmd/Win+Shift itself
        shotKeyAt = Date.now();
        shieldOn();
        if (/^[3456s]$/.test(k) || /^digit[3456]$/i.test(e.code || '') || e.code === 'KeyS') shot('screenshot shortcut');
        return;
      }
      if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && k === 'p') {
        if (isMock) e.preventDefault();
        I.print_attempts = (I.print_attempts || 0) + 1;
        log('print');
        return;
      }
      if (isMock && e.type === 'keydown' && (e.ctrlKey || e.metaKey) && (k === 's' || k === 'u')) e.preventDefault();
    }
    function isField(t) { return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); }
    function selText(t) {
      try { return ((t && t.ownerDocument) || document).getSelection().toString().replace(/\s+/g, ' ').trim(); } catch { return ''; }
    }
    function onCopy(e) {
      if (!armed || submittedRef.current || isField(e.target)) return;   // copying inside their own answer is fine
      const text = selText(e.target);
      if (!text) return;
      I.copy_attempts += 1;
      log(e.type === 'cut' ? 'copy' : 'copy', { text: text.slice(0, 80) });
      if (isMock) e.preventDefault();
    }
    function onDrag(e) {
      if (!armed || submittedRef.current || isField(e.target)) return;
      const text = selText(e.target);
      if (!text) return;
      I.copy_attempts += 1;
      log('copy', { text: text.slice(0, 80), how: 'drag' });
      if (isMock) e.preventDefault();
    }
    function onPaste(e) {
      if (!armed || submittedRef.current) return;
      let text = '';
      try { text = (e.clipboardData && e.clipboardData.getData('text')) || ''; } catch { /* empty */ }
      if (!text.trim()) return;
      I.paste_count = (I.paste_count || 0) + 1;
      log('paste', { text: text.replace(/\s+/g, ' ').trim().slice(0, 60) });
    }
    const printCss = '@media print { html, body { display: none !important; } }';
    const attached = [];
    function attach(win) {
      if (!win || attached.some(a => a.win === win)) return;
      try {
        const d = win.document;
        win.addEventListener('keydown', onKey, true);
        win.addEventListener('keyup', onKey, true);
        win.addEventListener('blur', soon);
        win.addEventListener('focus', soon);
        d.addEventListener('copy', onCopy, true);
        d.addEventListener('cut', onCopy, true);
        d.addEventListener('dragstart', onDrag, true);
        d.addEventListener('paste', onPaste, true);
        let st = null;
        if (isMock) {
          st = d.createElement('style');
          st.textContent = printCss;
          (d.head || d.documentElement).appendChild(st);
        }
        attached.push({ win, d, st });
      } catch { /* cross-origin */ }
    }
    attach(window);
    const frameEl = iframeRef.current;
    const attachFrame = () => attach(frameEl?.contentWindow);
    attachFrame();
    frameEl?.addEventListener('load', attachFrame);

    // --- strict only: side panels (Gemini etc.) / shrinking the window ---
    let fsSettling = false, fsTimer = null;
    function onFsTransition() {
      fsSettling = true;
      clearTimeout(fsTimer);
      fsTimer = setTimeout(() => { baseWidth = window.innerWidth; fsSettling = false; }, 800);
    }
    const touchDevice = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    function checkPanel() {
      if (!strict || touchDevice || !armed || fsSettling) return;
      if (sidePanelOpen()) trip('A browser side panel (e.g. an AI assistant) was opened.');
    }
    const panelTimer = setInterval(checkPanel, 1000);
    function onResize() {
      if (!strict || touchDevice || !armed || fsSettling) return;
      checkPanel();
      if (baseWidth - window.innerWidth > 60) trip('The window was resized or a browser side panel (e.g. an AI assistant) was opened.');
    }
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFsTransition);
    window.addEventListener('orientationchange', onFsTransition);

    return () => {
      clearTimeout(armTimer); clearInterval(poll); clearInterval(panelTimer); clearTimeout(fsTimer); clearTimeout(shieldTimer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('blur', soon);
      window.removeEventListener('focus', soon);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsTransition);
      window.removeEventListener('orientationchange', onFsTransition);
      frameEl?.removeEventListener('load', attachFrame);
      attached.forEach(({ win, d, st }) => {
        try {
          win.removeEventListener('keydown', onKey, true);
          win.removeEventListener('keyup', onKey, true);
          win.removeEventListener('blur', soon);
          win.removeEventListener('focus', soon);
          d.removeEventListener('copy', onCopy, true);
          d.removeEventListener('cut', onCopy, true);
          d.removeEventListener('dragstart', onDrag, true);
          d.removeEventListener('paste', onPaste, true);
          if (st) st.remove();
        } catch { /* frame gone */ }
      });
    };
  }, [reviewMode, contentReady, testId, practiceRL, mockId]);

  useEffect(() => {
    if (!leftNotice) return;
    const t = setTimeout(() => setLeftNotice(0), 6000);
    return () => clearTimeout(t);
  }, [leftNotice]);

  function submitWriting() {
    if (submittedRef.current) return;
    submittedRef.current = true;
    const detail = {};
    if (needsTask1) detail.part1 = { text: task1Text, wordCount: countWords(task1Text) };
    if (needsTask2) detail.part2 = { text: task2Text, wordCount: countWords(task2Text) };
    if (mockId) setMasked(true);
    const payload = {
      test_id: Number(testId),
      test_type: 'writing',
      score_raw: null,
      score_total: null,
      band_estimate: null,
      detail,
      started_at: startedAt.current,
      mock_id: mockId ? Number(mockId) : null
    };
    trySubmitAttemptWriting(payload, { band_estimate: null, detail });
  }

  // Writing has its own retry wrapper (rather than reusing trySubmitAttempt)
  // because a failed writing submission must clear writingDraft, not draft.
  function trySubmitAttemptWriting(payload, rForDisplay) {
    pendingSubmitRef.current = { payload, rForDisplay, isWriting: true };
    setSubmitError(null);
    api.submitAttempt(payload).then(saved => {
      clearWritingDraft(testId);
      clearTimer(testId);
      if (mockId) {
        if (seq) advanceMockSequence();
        else navigate('/mock', { replace: true });
      } else {
        setResult(rForDisplay);
        setSavedAttemptId(saved.id);
      }
    }).catch(err => {
      console.error('Could not submit writing attempt', err);
      const msg = err?.message || '';
      if (mockId && /already submitted/i.test(msg)) {
        clearWritingDraft(testId);
        clearTimer(testId);
        if (seq) advanceMockSequence();
        else navigate('/mock', { replace: true });
        return;
      }
      if (err?.code === 'signup_required') {
        setSubmitError('Your essay is saved on this device. Create a free account (then log in here) to send it to your teacher for a band score and feedback.');
        return;
      }
      setSubmitError(msg || 'Could not save your response. Check your connection and try again.');
    });
  }

  function exitToPractice() {
    document.fullscreenElement && document.exitFullscreen?.();
    if (mockId) clearQueue(mockId);
    if (reviewMode && reviewAttempt?.mock_id) { navigate(`/mock/results/${reviewAttempt.mock_id}`); return; }
    navigate(mockId ? '/mock' : type === 'writing' ? '/speaking-writing?tab=writing&view=practice' : `/practice?skill=${type}`);
  }

  function goAnalyze() {
    const id = savedAttemptId;
    setResult(null);
    if (id) navigate(`/practice/${type}/${testId}/review/${id}`, { replace: true });
  }

  // Writing review is shown as a simple summary card, not by re-running the iframe,
  // since writing needs the teacher's human band score + feedback, not DOM replay.
  if (reviewMode && type === 'writing') {
    return <WritingReview attempt={reviewAttempt} onExit={exitToPractice} />;
  }

  // Mock-section reading/listening review: answers only, never the original
  // test content (see AnswerListReview above). Standalone practice attempts
  // (no mock_id) fall through to the full iframe replay below, unchanged.
  if (reviewMode && type !== 'writing') {
    if (!reviewAttempt) {
      return <div className="main-content" style={{ maxWidth: 760, margin: '0 auto' }}><div className="card" style={{ color: 'var(--text-muted)' }}><Loader2 size={18} strokeWidth={2} className="spin" style={{ verticalAlign: -4, marginRight: 8 }} />Loading…</div></div>;
    }
    // Mock sections (and attempts without answer detail): if the test file
    // can't be shown, fall back to the plain answer list.
    if (reviewAttempt.mock_id && (!reviewAttempt.detail_json?.breakdown?.length || metaError)) {
      return <AnswerListReview attempt={reviewAttempt} type={type} onExit={exitToPractice} />;
    }
  }

  // e.g. a mock the teacher hasn't opened for this student yet
  if (metaError && (metaErrCode === 'trial_limit' || metaErrCode === 'signup_required')) {
    return (
      <div className="main-content" style={{ maxWidth: 560, margin: '60px auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '40px 28px' }}>
          <div className="auth-icon"><Lock size={24} strokeWidth={2} /></div>
          <h3 style={{ marginBottom: 6 }}>Unlock this {mockId ? 'mock test' : 'test'} — free</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 18 }}>{metaError}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => navigate('/signup')}><Sparkles size={15} /> Create free account</button>
            <button className="btn secondary" onClick={() => navigate(mockId ? '/mock' : '/practice')}>Back</button>
          </div>
        </div>
      </div>
    );
  }

  if (metaError) {
    return (
      <div className="main-content" style={{ maxWidth: 560, margin: '60px auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '40px 28px' }}>
          <div className="auth-icon bad"><AlertTriangle size={24} strokeWidth={2} /></div>
          <h3 style={{ marginBottom: 6 }}>Can’t open this test</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 18 }}>{metaError}</p>
          <button className="btn" onClick={() => navigate(mockId ? '/mock' : '/practice')}>{mockId ? 'Go to Mock Center' : 'Back to practice'}</button>
        </div>
      </div>
    );
  }

  if (!reviewMode && gateActive && !ready) {
    return <ReadyGate type={type} meta={meta} onReady={confirmReady} onExit={exitToPractice} practice={practiceRL} mock={!!mockId} />;
  }

  const timerClass = timeLeft == null ? '' : timeLeft <= 60 ? 'timer-pill danger' : timeLeft <= 300 ? 'timer-pill warn' : 'timer-pill';

  return (
    <div className="fullscreen-runner">
      <div className="runner-topbar">
        <div className="runner-title">{meta?.title || 'Loading test…'}{redo && <span className="redo-badge">Redo · not saved</span>}</div>
        <div className="runner-actions">
          {timeLeft != null && <div className={timerClass}><Timer size={14} strokeWidth={2.4} /> {formatTime(timeLeft)}</div>}
          {reviewMode && reviewRows && (
            <button className={`btn${reviewPanel ? '' : ' secondary'}`} onClick={() => setReviewPanel(v => !v)}>
              <ListChecks size={14} strokeWidth={2.2} /> My answers · {reviewRows.filter(r => r.correct).length}/{reviewRows.length}
            </button>
          )}
          {reviewMode && reviewRows && !reviewAttempt?.mock_id && (type === 'reading' || type === 'listening') && (
            <button className="btn secondary" onClick={() => navigate(`/practice/${type}/${testId}/analyze?from=${attemptId}`)}>Analysis Studio</button>
          )}
          <button className="btn secondary" onClick={toggleFullscreen}>
            {isFullscreen ? <><Minimize2 size={14} strokeWidth={2.2} /> Exit fullscreen</> : <><Maximize2 size={14} strokeWidth={2.2} /> Fullscreen</>}
          </button>
          <button className="btn secondary" onClick={exitToPractice}>Exit</button>
        </div>
      </div>

      {type === 'listening' && meta?.audio_url && (
        <div className="audio-bar">
          <span className="audio-label icon-text"><Headphones size={14} strokeWidth={2.2} /> Recording</span>
          <AudioPlayer
            src={
              isGoogleDriveUrl(meta.audio_url) && extractDriveFileId(meta.audio_url)
                ? `/api/tests/${testId}/audio`
                : meta.audio_url
            }
            label="Recording"
            controls={redo || reviewMode}
            initialTime={redo || reviewMode ? null : readAudioPos(testId)}
            onProgress={redo || reviewMode ? null : (t) => writeAudioPos(testId, t)}
          />
        </div>
      )}

      {isNativeWriting ? (
        <WritingWorkspace
          meta={meta}
          testId={testId}
          needsTask1={needsTask1}
          needsTask2={needsTask2}
          activeTask={activeTask}
          setActiveTask={setActiveTask}
          task1Text={task1Text}
          setTask1Text={setTask1Text}
          task2Text={task2Text}
          setTask2Text={setTask2Text}
          onSubmit={submitWriting}
        />
      ) : (
        meta && (reviewMode && reviewRows ? (
          <div className="review-split">
            <iframe
              ref={iframeRef}
              title="test"
              src={`/api/tests/${testId}/file`}
              onLoad={handleIframeLoad}
            />
            {reviewPanel && (
              <aside className="review-side">
                <div className="review-side-head">
                  <strong>My answers</strong>
                  <button className="cadm-mini" onClick={() => setReviewPanel(false)} aria-label="Close"><XCircle size={15} /></button>
                </div>
                <AnswerReview partWord={type === 'reading' ? 'Passage' : 'Part'} review={{ from: 'test', rows: reviewRows }} onlyWrong={reviewOnlyWrong} setOnlyWrong={setReviewOnlyWrong}
                  showMarks={reviewMarks} setShowMarks={setReviewMarks}
                  onGoto={q => { postKit({ cmd: 'goto-q', q }); if (window.innerWidth <= 900) setReviewPanel(false); }} />
              </aside>
            )}
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            title="test"
            src={`/api/tests/${testId}/file`}
            onLoad={handleIframeLoad}
          />
        ))
      )}

      {leftNotice > 0 && practiceRL && !result && (
        <div className="leave-toast" role="status">
          <AlertTriangle size={16} strokeWidth={2.2} />
          <span>You left the test{leftNotice > 1 ? ` (${leftNotice} times)` : ''}. Practice isn’t submitted automatically, but your teacher can see how many times you leave.</span>
        </div>
      )}
      {shield && (
        <div className="shot-shield" role="alert">
          <AlertTriangle size={30} strokeWidth={2} />
          <strong>Screenshots aren’t allowed during the mock test.</strong>
          <span>This attempt has been reported to your teacher.</span>
        </div>
      )}

      {result && redo && (
        <div className="results-overlay">
          <div className="results-modal">
            <h2>Redo complete</h2>
            <p>Score: <strong>{result.score_raw}/{result.score_total}</strong> · Estimated band: <strong>{formatBand(result.band_estimate) ?? '—'}</strong></p>
            <p style={{ color: 'var(--text-muted)', fontSize: 13.5 }}>This redo isn't saved and doesn't count in your analytics. Your first attempt and its review stay the same.</p>
            <div className="actions">
              <button className="btn secondary" onClick={() => setResult(null)}>See my answers</button>
              <button className="btn secondary" onClick={() => window.location.reload()}>Redo again</button>
              {redoFrom && <button className="btn secondary" onClick={() => navigate(`/practice/${type}/${testId}/review/${redoFrom}`, { replace: true })}>Saved review</button>}
              <button className="btn" onClick={exitToPractice}>Exit</button>
            </div>
          </div>
        </div>
      )}

      {result && !redo && !reviewMode && !seq && !mockId && (
        <div className="results-overlay">
          <div className="results-modal">
            <h2>Test complete</h2>
            {autoReason && <p style={{ color: 'var(--bad)', fontSize: 14 }}>Your test was submitted automatically: {autoReason}</p>}
            {result.score_total != null ? (
              <p>Score: <strong>{result.score_raw}/{result.score_total}</strong> · Estimated band: <strong>{formatBand(result.band_estimate) ?? '—'}</strong></p>
            ) : (
              <p>Estimated band: <strong>{formatBand(result.band_estimate) ?? '—'}</strong> (your teacher will confirm the final band and leave feedback)</p>
            )}
            {isGuest && (
              <div className="trial-result-cta">
                <Sparkles size={16} />
                <span>Nice work! Create a free account to keep this score, track your band over time and unlock every test.</span>
                <button className="btn sm" onClick={() => navigate('/signup')}>Save my progress</button>
              </div>
            )}
            <div className="actions">
              <button className="btn" onClick={goAnalyze} disabled={!savedAttemptId}>Review my answers</button>
              {(type === 'reading' || type === 'listening') && (
                <button className="btn secondary" disabled={!savedAttemptId}
                  onClick={() => { const id = savedAttemptId; setResult(null); navigate(`/practice/${type}/${testId}/analyze?from=${id}`, { replace: true }); }}>Analysis Studio</button>
              )}
              <button className="btn secondary" onClick={exitToPractice}>Exit</button>
            </div>
          </div>
        </div>
      )}

      {!masked && submitError && (
        <div className="submit-error-toast">
          <AlertTriangle size={18} />
          <span>{submitError}</span>
          {isGuest
            ? <button className="btn sm" onClick={() => navigate('/signup')}>Create free account</button>
            : <button className="btn sm" onClick={retrySubmit}>Try again</button>}
          <button className="btn secondary sm" onClick={() => setSubmitError(null)}>Close</button>
        </div>
      )}

      {masked && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 500,
          background: 'var(--surface)', color: 'var(--text)', padding: 24,
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12
        }}>
          {submitError ? (
            <>
              <div className="auth-icon bad" style={{ margin: 0 }}><AlertTriangle size={24} strokeWidth={2} /></div>
              <div style={{ fontWeight: 600 }}>Couldn't submit your answers</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 320, textAlign: 'center' }}>{submitError}</div>
              <button className="btn" onClick={retrySubmit}>Try again</button>
            </>
          ) : (
            <>
              <div className="auth-icon ok" style={{ margin: 0 }}><Loader2 size={24} strokeWidth={2} className="spin" /></div>
              <div style={{ fontWeight: 600 }}>Submitting your answers…</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Moving to the next section</div>
              {autoReason && (
                <div style={{ fontSize: 13, color: 'var(--bad)', maxWidth: 340, textAlign: 'center' }}>
                  Auto-submitted: {autoReason}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---- "Are you ready?" confirmation shown before each Full Mock section ----
// Nothing about the section — timer, audio, questions, the writing prompt —
// starts until the student actively confirms here. Keeps every section of a
// full mock deliberately started, the same way the real exam is.
const SECTION_LABEL = { listening: 'Listening', reading: 'Reading', writing: 'Writing' };
const SECTION_ICON = { listening: Headphones, reading: BookOpen, writing: PenLine };
const SECTION_NOTES = {
  listening: 'The recording will start playing automatically the moment you click Start — there\u2019s no play button, and no pausing, rewinding, or skipping ahead, just like the real exam.',
  reading: 'The passages and questions will load once you start. Manage your own time across the whole section.',
  writing: 'You\u2019ll write your response(s) directly in the box provided. Make sure you\u2019re ready to focus for the full time.'
};

function ReadyGate({ type, meta, onReady, onExit, practice = false, mock = false }) {
  const [panelOpen, setPanelOpen] = useState(sidePanelOpen());
  useEffect(() => {
    const id = setInterval(() => setPanelOpen(sidePanelOpen()), 500);
    return () => clearInterval(id);
  }, []);
  const label = SECTION_LABEL[type] || (type ? type[0].toUpperCase() + type.slice(1) : 'Section');
  return (
    <div className="fullscreen-runner">
      <div className="runner-topbar">
        <div className="runner-title">{meta?.title || 'Loading test…'}</div>
        <div className="runner-actions">
          <button className="btn secondary" onClick={onExit}>Exit</button>
        </div>
      </div>
      <div className="ready-gate">
        <div className="card ready-gate-card">
          <div className="auth-icon">{(() => { const I = SECTION_ICON[type] || FileText; return <I size={26} strokeWidth={2} />; })()}</div>
          <h2 style={{ margin: '0 0 8px' }}>Ready to start {label}?</h2>
          {meta?.duration_minutes && (
            <p style={{ color: 'var(--text-muted)', marginBottom: 10 }}>
              Time limit: <strong>{meta.duration_minutes} minutes</strong>, starting the moment you click Start.
            </p>
          )}
          <p style={{ color: 'var(--text-muted)', marginBottom: 12 }}>{SECTION_NOTES[type] || ''}</p>
          {practice ? (
            <p className="ready-gate-note">
              <AlertTriangle size={16} strokeWidth={2.2} /> <span>Practice isn’t submitted automatically if you leave this tab — but your teacher can see how many times you switched tabs or windows.</span>
            </p>
          ) : (
            <p className="ready-gate-warning">
              <AlertTriangle size={16} strokeWidth={2.2} /> <span>Do not switch tabs, open a new tab, or leave this window. Your test will be submitted automatically.{mock ? ' Screenshots, printing and copying are blocked and reported to your teacher.' : ''}</span>
            </p>
          )}
          {panelOpen && !practice && (
            <p className="ready-gate-warning">
              A browser side panel (such as Gemini) is open. Close it to start — opening it during the test will submit your answers automatically.
            </p>
          )}
          <button className="btn" onClick={onReady} disabled={panelOpen && !practice}>I'm ready — Start {label}</button>
        </div>
      </div>
    </div>
  );
}

// ---- Native writing split-screen workspace ----
// Left: the prompt (and Task 1 image, if any). Right: the student's response,
// with a live word count. When both tasks are assigned, a tab switcher lets
// the student move between them without losing what they've typed.
function WritingWorkspace({ meta, testId, needsTask1, needsTask2, activeTask, setActiveTask, task1Text, setTask1Text, task2Text, setTask2Text, onSubmit }) {
  const showingTask1 = activeTask === 'task1' && needsTask1;
  const text = showingTask1 ? task1Text : task2Text;
  const setText = showingTask1 ? setTask1Text : setTask2Text;
  const minWords = showingTask1 ? 150 : 250;
  const wordCount = countWords(text);

  return (
    <div className="writing-workspace">
      {needsTask1 && needsTask2 && (
        <div className="writing-tabs">
          <button className={activeTask === 'task1' ? 'active' : ''} onClick={() => setActiveTask('task1')}>
            Task 1 {countWords(task1Text) > 0 && <span className="wc-dot">{countWords(task1Text)}w</span>}
          </button>
          <button className={activeTask === 'task2' ? 'active' : ''} onClick={() => setActiveTask('task2')}>
            Task 2 {countWords(task2Text) > 0 && <span className="wc-dot">{countWords(task2Text)}w</span>}
          </button>
        </div>
      )}
      <div className="writing-split">
        <div className="writing-pane writing-prompt-pane">
          <div className="writing-pane-label">{showingTask1 ? 'Task 1' : 'Task 2'}</div>
          <p className="writing-prompt-text">{showingTask1 ? meta.writing_task1_prompt : meta.writing_task2_prompt}</p>
          {showingTask1 && meta.has_task1_image && (
            <img className="writing-task-image" src={`/api/tests/${testId}/task1-image`} alt="Task 1 visual" />
          )}
        </div>
        <div className="writing-pane writing-answer-pane">
          <div className="writing-pane-label">Your response</div>
          <textarea
            className="writing-textarea"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={`Start writing your ${showingTask1 ? 'Task 1' : 'Task 2'} response here…`}
          />
          <div className="writing-footer">
            <span className={wordCount < minWords ? 'wc-low' : 'wc-ok'}>{wordCount} words <span style={{ opacity: 0.6 }}>(min {minWords})</span></span>
            <button className="btn" onClick={onSubmit}>Submit</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WritingReview({ attempt, onExit }) {
  if (!attempt) return null;
  // detail_json is already a parsed object (Postgres JSONB is auto-parsed by
  // the pg driver) — JSON.parse-ing it here used to throw and crash this
  // whole review screen, which is why students couldn't see their band.
  const detail = attempt.detail_json || {};
  return (
    <div className="main-content" style={{ maxWidth: 800, margin: '0 auto' }}>
      <div className="topbar-row">
        <div className="welcome-title">Writing review</div>
        <button className="btn secondary" onClick={onExit}>Exit</button>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Scores</h3>
        <p>Auto-estimated band: <strong>{formatBand(attempt.band_estimate) ?? '—'}</strong></p>
        <p>Teacher's final band: <strong>{formatBand(attempt.band_final) ?? 'Awaiting review'}</strong></p>
      </div>
      {['part1', 'part2'].map(p => detail[p] && (
        <div className="card" key={p} style={{ marginBottom: 16 }}>
          <h3>{p === 'part1' ? 'Task 1' : 'Task 2'} ({detail[p].wordCount} words)</h3>
          <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{detail[p].text}</p>
        </div>
      ))}
    </div>
  );
}

// Mock-section review for reading/listening: shows just the student's
// answers next to the correct ones (from detail_json.breakdown), NOT the
// original test file. Unlike standalone practice review — which replays the
// full passage/audio and questions inside the uploaded test's own iframe —
// a mock's test content stays hidden even after the admin opens review, so
// the underlying test material (which other students may still be sitting)
// never gets exposed. Only the score, question numbers, and answers do.
function AnswerListReview({ attempt, type, onExit }) {
  if (!attempt) return null;
  const breakdown = (attempt.detail_json || {}).breakdown || [];
  const partLabel = type === 'reading' ? 'Passage' : 'Part';

  const grouped = {};
  breakdown.forEach(row => {
    const key = row.part ?? 0;
    (grouped[key] = grouped[key] || []).push(row);
  });
  const partKeys = Object.keys(grouped).map(Number).sort((a, b) => a - b);

  return (
    <div className="main-content" style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="topbar-row">
        <div className="welcome-title">{type[0].toUpperCase() + type.slice(1)} review</div>
        <button className="btn secondary" onClick={onExit}>Exit</button>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Score</h3>
        <p>
          {attempt.score_raw != null ? `${attempt.score_raw}/${attempt.score_total} correct` : '—'}
          {attempt.band_final != null ? ` · Band ${formatBand(attempt.band_final)}` : ''}
        </p>
      </div>
      {breakdown.length === 0 ? (
        <div className="card"><p style={{ color: 'var(--text-muted)' }}>No answer detail available for this attempt.</p></div>
      ) : partKeys.map(p => (
        <div className="card" key={p} style={{ marginBottom: 16 }}>
          {p > 0 && <h3>{partLabel} {p}</h3>}
          <table className="simple-table">
            <thead><tr><th>Q</th><th>Your answer</th><th>Correct answer</th><th></th></tr></thead>
            <tbody>
              {grouped[p].slice().sort((a, b) => a.q - b.q).map(row => (
                <tr key={row.q}>
                  <td>{row.q}</td>
                  <td>{row.answer || '—'}</td>
                  <td>{row.correctAnswer ?? '—'}</td>
                  <td>{row.correct
                    ? <CheckCircle2 size={16} strokeWidth={2} color="var(--ok)" />
                    : <XCircle size={16} strokeWidth={2} color="var(--bad)" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
