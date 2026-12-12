import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft, Languages, Link2, Ban, Highlighter, StickyNote, Download, Pause, Play, CheckCircle2, Loader2,
  PanelRightClose, PanelRightOpen, Plus, Trash2, Headphones, BookOpen, ChevronLeft, ChevronRight, X, Microscope, Check, Info, Maximize2, Minimize2,
  ListChecks, NotebookPen, HelpCircle, Layers
} from 'lucide-react';
import { api } from '../api/client';
import { useStudyTimer } from '../context/StudyTimerContext';
import { readingListeningBridgeScript, isGoogleDriveUrl, extractDriveFileId } from './TestRunner';
import AudioPlayer from '../components/AudioPlayer';
import AnswerReview from '../components/AnswerReview';
import { analysisKit } from '../utils/analysisKit';
import { buildTaskHtml } from '../utils/trainerHtml';
import { restoreHighlights } from '../utils/userHighlights';
import { formatBand } from '../utils/band';

const PAIR_COLORS = ['#5651c9', '#0891b2', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0d9488', '#dc2626'];
const EMPTY = { marks: [], keywords: [], notes: '', answers: {}, seconds: 0, result: null };
const uid = () => Math.random().toString(36).slice(2, 10);
const TIP_KEY = 'ielts_analysis_tip_v1';

function clock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(r).padStart(2, '0')}`;
}
function driveDirect(url) {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : url;
}

// Analysis Studio — one screen for both practice tests ("Analyse" on a test
// card) and Trainer tasks. No time limit, no auto-submit; the student marks
// up the text and questions, builds a keyword table, and downloads a PDF.
export default function AnalysisStudio({ kind = 'test' }) {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const timer = useStudyTimer();
  const refId = kind === 'trainer' ? params.taskId : params.testId;
  const type = kind === 'trainer' ? null : params.type;

  const [src, setSrc] = useState(null);        // { title, skill, url?, html?, audio?, back, backLabel, task? }
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [iframeReady, setIframeReady] = useState(false);
  const [kitReady, setKitReady] = useState(false);
  const [sel, setSel] = useState(null);
  const [toolMode, setToolMode] = useState(null); // null | 'translation' | 'distractor' | 'note'
  const [draftText, setDraftText] = useState('');
  const [markPop, setMarkPop] = useState(null);   // { id, rect }
  const [pendingPair, setPendingPair] = useState(null);
  const [tab, setTab] = useState('keywords');
  const [review, setReview] = useState(null);       // { from: 'test' | 'check', rows: breakdown }
  const [showMarks, setShowMarks] = useState(true);  // ✓ / ✗ shown on the test itself
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth > 900);
  const [running, setRunning] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [missing, setMissing] = useState([]);
  const [toast, setToast] = useState('');
  const [showTip, setShowTip] = useState(() => { try { return !localStorage.getItem(TIP_KEY); } catch { return true; } });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [isFull, setIsFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const h = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => {
      document.removeEventListener('fullscreenchange', h);
      try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
    };
  }, []);
  function toggleFull() {
    try {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    } catch { /* not supported (e.g. iPhone) */ }
  }

  const iframeRef = useRef(null);
  const savedHlRef = useRef(null); // highlights the student made while taking the test
  const frameWrapRef = useRef(null);
  const dataRef = useRef(null);
  const secondsRef = useRef(0);
  const saveTimer = useRef(null);
  const dirty = useRef(false);
  const sessionSecs = useRef(0);
  const injected = useRef(false);
  const toolModeRef = useRef(null);
  const lastPopAt = useRef(0);
  const snapWait = useRef({});
  const pendingRestore = useRef([]);

  // ---------- load ----------
  useEffect(() => {
    let alive = true;
    setSrc(null); setData(null); setError(''); setIframeReady(false); setKitReady(false); injected.current = false;
    (async () => {
      try {
        let s;
        if (kind === 'trainer') {
          const t = await api.trainerTask(refId);
          s = {
            title: t.title, skill: t.skill, sub: t.qtype, task: t,
            back: `/trainer/${t.type_id}`, backLabel: t.qtype,
            url: t.mode === 'html' ? `/api/trainer/tasks/${t.id}/file` : null,
            html: t.mode === 'html' ? null : buildTaskHtml(t.data, t.title),
            audio: t.audio_url ? (isGoogleDriveUrl(t.audio_url) ? driveDirect(t.audio_url) : t.audio_url) : null
          };
        } else {
          if (!['reading', 'listening'].includes(type)) throw new Error('Only Reading and Listening tests can be analysed.');
          const m = await api.testMeta(refId);
          s = {
            title: m.title, skill: type, sub: type === 'reading' ? 'Reading' : 'Listening', meta: m,
            back: `/practice?skill=${type}`, backLabel: 'Listening & Reading',
            url: `/api/tests/${refId}/file`,
            audio: type === 'listening' && m.audio_url
              ? (isGoogleDriveUrl(m.audio_url) && extractDriveFileId(m.audio_url) ? `/api/tests/${refId}/audio` : m.audio_url) : null
          };
        }
        const saved = await api.getAnalysis(kind, refId).catch(() => ({ data: null }));
        let d = { ...EMPTY, ...(saved?.data || {}) };
        // Analysing a test already taken: start from the student's own answers.
        // Answers missing from the studio are filled from that attempt, and its
        // real score is kept so the header always shows the true test result.
        const from = search.get('from');
        if (kind === 'test' && from) {
          try {
            const att = await api.getAttempt(from);
            if (att && String(att.test_id) === String(refId)) {
              const ans = {};
              (att?.detail_json?.breakdown || []).forEach(r => { if (r.answer != null && r.answer !== '') ans[r.q] = r.answer; });
              savedHlRef.current = att?.detail_json?.highlights || null;
              if (att?.detail_json?.breakdown?.length && alive) { setReview({ from: 'test', rows: att.detail_json.breakdown }); setTab('answers'); }
              d = { ...d, answers: { ...ans, ...(d.answers || {}) } };
              if (att.score_total) {
                d.attempt = { id: att.id, correct: att.score_raw, total: att.score_total, band: att.band_final ?? att.band_estimate ?? null };
              }
            }
          } catch { /* fine — start blank */ }
        }
        if (!alive) return;
        dataRef.current = d;
        secondsRef.current = d.seconds || 0;
        setSeconds(d.seconds || 0);
        setData(d);
        setSrc(s);
      } catch (e) {
        if (alive) setError(e.message || 'Could not open this test.');
      }
    })();
    return () => { alive = false; };
  }, [kind, refId, type]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- saving ----------
  const flush = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (!dataRef.current || !dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    try {
      await api.saveAnalysis(kind, refId, { ...dataRef.current, seconds: Math.round(secondsRef.current) });
      setSaveState('saved');
    } catch {
      dirty.current = true;
      setSaveState('error');
    }
  }, [kind, refId]);

  const update = useCallback((fn) => {
    setData(prev => {
      const next = typeof fn === 'function' ? fn(prev) : { ...prev, ...fn };
      dataRef.current = next;
      return next;
    });
    dirty.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 1200);
  }, [flush]);

  useEffect(() => {
    const iv = setInterval(() => { if (dirty.current) flush(); }, 30000);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onHide); };
  }, [flush]);

  // ---------- count-up timer (only while this tab is visible) ----------
  useEffect(() => {
    if (!data) return;
    const iv = setInterval(() => {
      if (!running || document.visibilityState !== 'visible') return;
      secondsRef.current += 1;
      sessionSecs.current += 1;
      setSeconds(secondsRef.current);
      if (sessionSecs.current % 30 === 0) dirty.current = true;
    }, 1000);
    return () => clearInterval(iv);
  }, [running, !!data]); // eslint-disable-line react-hooks/exhaustive-deps

  // On leave: save, and count the time as study time for the skill.
  useEffect(() => () => {
    dirty.current = true;
    flush();
    const secs = sessionSecs.current;
    sessionSecs.current = 0;
    const skill = src?.skill || type;
    if (secs >= 60 && skill && !(timer?.running && timer.mode === 'focus')) {
      api.logStudySession({ skill, seconds: Math.min(secs, 14400), ended_at: new Date().toISOString() }).catch(() => {});
    }
  }, [src?.skill]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- iframe wiring ----------
  const send = useCallback((msg) => {
    const w = iframeRef.current?.contentWindow;
    if (w) w.postMessage({ source: 'ielts-analysis-parent', ...msg }, '*');
  }, []);

  useEffect(() => {
    if (!iframeReady || injected.current || !src) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      const doc = win.document;
      const bandKind = src.skill === 'listening' ? 'listening' : (src.meta?.reading_variant === 'general' ? 'general' : 'academic');
      const b = doc.createElement('script');
      b.textContent = readingListeningBridgeScript(bandKind);
      doc.body.appendChild(b);
      const k = doc.createElement('script');
      k.textContent = `(${analysisKit.toString()})();`;
      doc.body.appendChild(k);
      injected.current = true;
    } catch (e) {
      setError('This test file could not be opened in the studio.');
    }
  }, [iframeReady, src]);

  const keywordsMeta = useMemo(() => {
    const m = {};
    (data?.keywords || []).forEach((k, i) => { m[k.id] = { tag: `K${i + 1}`, color: k.color || PAIR_COLORS[i % PAIR_COLORS.length] }; });
    return m;
  }, [data?.keywords]);

  const renderMarks = useCallback(() => {
    const d = dataRef.current;
    if (!d) return;
    const marks = (d.marks || []).map(mk => {
      const out = { id: mk.id, type: mk.type, quote: mk.quote, prefix: mk.prefix, suffix: mk.suffix };
      if (mk.type === 'translation') { out.label = mk.text; out.title = mk.text; }
      if (mk.type === 'distractor') out.title = mk.text ? `Distractor: ${mk.text}` : 'Distractor';
      if (mk.type === 'note') out.title = mk.text;
      if (mk.type === 'pair') {
        const km = keywordsMeta[mk.pair];
        if (km) { out.tag = km.tag; out.color = km.color; out.title = `${km.tag} — ${mk.role === 'q' ? 'question keyword' : 'paraphrase in the text'}`; }
      }
      return out;
    });
    send({ cmd: 'render', marks });
  }, [send, keywordsMeta]);

  useEffect(() => { if (kitReady) renderMarks(); }, [kitReady, data?.marks, keywordsMeta, renderMarks]);

  // ✓ / ✗ on the test: wait a moment so restored answers are on the page first
  useEffect(() => {
    if (!kitReady) return;
    const rows = review && showMarks ? review.rows : [];
    const t = setTimeout(() => send({ cmd: 'results', rows, hideKey: kind === 'trainer' }), review?.from === 'test' ? 1600 : 50);
    return () => clearTimeout(t);
  }, [kitReady, review, showMarks, send, kind]);

  useEffect(() => {
    function onMsg(e) {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const d = e.data || {};
      if (d.source === 'ielts-analysis') {
        if (d.kind === 'ready') {
          setKitReady(true);
          const ans = dataRef.current?.answers;
          if (ans && Object.keys(ans).length) send({ cmd: 'answers', answers: ans });
          const hl = savedHlRef.current;
          if (hl && hl.length) setTimeout(() => {
            try { const doc = iframeRef.current?.contentDocument; if (doc) restoreHighlights(doc, hl); } catch (err) { console.warn('[highlights] restore failed', err); }
          }, 1500);
        } else if (d.kind === 'sel') {
          lastPopAt.current = Date.now();
          setMarkPop(null);
          setToolMode(null); setDraftText('');
          setSel(d);
          if (d.tooLong) setTimeout(() => setSel(cur => (cur === d ? null : cur)), 2500);
        } else if (d.kind === 'sel-clear') {
          setSel(s => (s && toolModeRef.current ? s : null));
        } else if (d.kind === 'scroll') {
          // the browser scrolls a clicked/selected word into view right after
          // the click — only a real scroll later closes the floating bar
          if (Date.now() - lastPopAt.current < 500) return;
          if (!toolModeRef.current) setSel(null);
          setMarkPop(null);
        } else if (d.kind === 'mark') {
          lastPopAt.current = Date.now();
          setSel(null); setToolMode(null);
          setMarkPop({ id: d.id, rect: d.rect });
        } else if (d.kind === 'restore') {
          pendingRestore.current = (d.pending || []).map(String);
        } else if (d.kind === 'snapshot') {
          const r = snapWait.current[d.id];
          if (r) { delete snapWait.current[d.id]; r(d.blocks || []); }
        } else if (d.kind === 'rendered') {
          setMissing(d.missing || []);
        } else if (d.kind === 'results-cleared') {
          setShowMarks(false);
        }
      } else if (d.source === 'ielts-bridge') {
        if (d.kind === 'draft') {
          // answers that haven't been put back on the page yet must not be
          // dropped just because the page can't report them
          const prevAns = dataRef.current?.answers || {};
          const merged = { ...(d.answers || {}) };
          pendingRestore.current.forEach(q => { if (merged[q] == null && prevAns[q] != null) merged[q] = prevAns[q]; });
          if (JSON.stringify(merged) !== JSON.stringify(prevAns)) update(x => ({ ...x, answers: merged }));
        } else if (d.kind === 'result' && d.result) {
          const r = { correct: d.result.score_raw, total: d.result.score_total, band: d.result.band_estimate };
          update(x => ({ ...x, result: r }));
          if (d.result.detail?.breakdown?.length) { setReview({ from: 'check', rows: d.result.detail.breakdown }); setShowMarks(true); }
          const miss = pendingRestore.current;
          setToast(miss.length
            ? `Checked: ${r.correct}/${r.total}. ${miss.length > 1 ? `${miss.length} answers` : '1 answer'} from your test (Q${miss.slice(0, 6).join(', Q')}${miss.length > 6 ? '…' : ''}) ${miss.length > 1 ? 'aren’t' : 'isn’t'} on the page yet — open that part, then check again.`
            : `Checked: ${r.correct}/${r.total} correct`);
          if (kind === 'trainer' && r.total) api.trainerProgress(refId, r.correct, r.total).catch(() => {});
        }
      }
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [send, update, kind, refId]);

  useEffect(() => { toolModeRef.current = toolMode; }, [toolMode]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), toast.length > 60 ? 8000 : 3200); return () => clearTimeout(t); }, [toast]);

  // ---------- actions ----------
  const anchor = s => ({ quote: s.quote, prefix: s.prefix, suffix: s.suffix });
  const closeSel = () => { setSel(null); setToolMode(null); setDraftText(''); send({ cmd: 'clear-sel' }); };

  function addMark(type, extra = {}) {
    if (!sel) return;
    const mk = { id: uid(), type, ...anchor(sel), ...extra };
    update(d => ({ ...d, marks: [...d.marks, mk] }));
    closeSel();
    return mk;
  }
  function startKeyword() {
    if (!sel) return;
    const id = uid();
    const color = PAIR_COLORS[(dataRef.current.keywords || []).length % PAIR_COLORS.length];
    const isQ = sel.side === 'q';
    const row = { id, q: sel.q || '', question: isQ ? sel.quote : '', passage: isQ ? '' : sel.quote, translation: '', note: '', color };
    const mk = { id: uid(), type: 'pair', pair: id, role: isQ ? 'q' : 'p', ...anchor(sel) };
    update(d => ({ ...d, keywords: [...d.keywords, row], marks: [...d.marks, mk] }));
    setPendingPair({ id, need: isQ ? 'p' : 'q' });
    if (panelOpen) setTab('keywords'); // a hidden panel stays hidden — the row is just added to the table
    closeSel();
    setToast(isQ ? 'Now select the matching words in the text' : 'Now select the words in the question it matches');
  }
  function completePair() {
    if (!sel || !pendingPair) return;
    const { id, need } = pendingPair;
    const mk = { id: uid(), type: 'pair', pair: id, role: need, ...anchor(sel) };
    update(d => ({
      ...d,
      marks: [...d.marks, mk],
      keywords: d.keywords.map(k => k.id !== id ? k : need === 'p'
        ? { ...k, passage: k.passage ? `${k.passage} / ${sel.quote}` : sel.quote }
        : { ...k, question: k.question ? `${k.question} / ${sel.quote}` : sel.quote, q: k.q || sel.q || '' })
    }));
    setPendingPair(null);
    closeSel();
    if (!panelOpen) setToast(`K${dataRef.current.keywords.findIndex(k => k.id === id) + 1} added to the keyword table`);
  }
  function saveTool() {
    const text = draftText.trim();
    if (toolMode === 'translation' && !text) return;
    addMark(toolMode, { text });
    // switch tabs only while the panel is open; a hidden panel stays as it was
    if (panelOpen && toolMode === 'distractor') setTab('distractors');
    if (panelOpen && toolMode === 'translation') setTab('translations');
  }
  function deleteMark(id) {
    update(d => {
      const mk = d.marks.find(m => m.id === id);
      let marks = d.marks.filter(m => m.id !== id);
      let keywords = d.keywords;
      if (mk?.type === 'pair' && !marks.some(m => m.pair === mk.pair)) keywords = keywords.filter(k => k.id !== mk.pair);
      return { ...d, marks, keywords };
    });
    setMarkPop(null);
  }
  function setReason(q, key) {
    update(d => {
      const reasons = { ...(d.reasons || {}) };
      if (reasons[q] === key) delete reasons[q]; else reasons[q] = key;
      return { ...d, reasons };
    });
  }
  // translations → a flashcard deck named after this test
  const [deckBusy, setDeckBusy] = useState(false);
  async function translationsToCards() {
    const list = (dataRef.current?.marks || []).filter(m => m.type === 'translation' && m.text && m.quote)
      .map(m => ({ en: m.quote.slice(0, 200), tr: m.text.slice(0, 300) }));
    const kws = (dataRef.current?.keywords || []).filter(k => k.translation && (k.passage || k.question))
      .map(k => ({ en: (k.passage || k.question).split(' / ')[0].slice(0, 200), tr: k.translation.slice(0, 300), example: k.question && k.passage ? `${k.question} → ${k.passage}` : '' }));
    const cards = [...list, ...kws];
    if (!cards.length) { setToast('Add some translations first.'); return; }
    setDeckBusy(true);
    try {
      const r = await api.saveWords(src.title.slice(0, 80), cards);
      setToast(r.added.length ? `${r.added.length} word${r.added.length > 1 ? 's' : ''} added to your deck “${r.deck.title}” (Vocabulary → My flashcards).` : 'These words are already in your flashcards.');
    } catch (e) { setToast(e.message); }
    setDeckBusy(false);
  }
  function editMark(id, text) { update(d => ({ ...d, marks: d.marks.map(m => m.id === id ? { ...m, text } : m) })); }
  function deleteKeyword(id) {
    update(d => ({ ...d, keywords: d.keywords.filter(k => k.id !== id), marks: d.marks.filter(m => m.pair !== id) }));
    if (pendingPair?.id === id) setPendingPair(null);
  }
  function addKeywordRow() {
    const color = PAIR_COLORS[(dataRef.current.keywords || []).length % PAIR_COLORS.length];
    update(d => ({ ...d, keywords: [...d.keywords, { id: uid(), q: '', question: '', passage: '', translation: '', note: '', color }] }));
  }
  function editKeyword(id, field, value) { update(d => ({ ...d, keywords: d.keywords.map(k => k.id === id ? { ...k, [field]: value } : k) })); }
  function focusMark(id) { send({ cmd: 'focus', id }); if (window.innerWidth <= 900) setPanelOpen(false); }

  function checkAnswers() {
    const w = iframeRef.current?.contentWindow;
    try {
      if (typeof w?.__ieltsCheckOnly === 'function') w.__ieltsCheckOnly();
      else w?.__ieltsForceSubmit?.();
    } catch { /* the file's own check can throw */ }
  }

  // Ask the test page for its text (with every translation and mark) so the
  // PDF can print the passage and questions the way the student sees them.
  function snapshotText() {
    return new Promise(resolve => {
      const id = uid();
      const t = setTimeout(() => { delete snapWait.current[id]; resolve(null); }, 2500);
      snapWait.current[id] = blocks => { clearTimeout(t); resolve(blocks); };
      send({ cmd: 'snapshot', id });
    });
  }

  async function downloadPdf() {
    setPdfBusy(true);
    const blocks = await snapshotText();
    if (blocks && blocks.length) dataRef.current = { ...dataRef.current, doc: blocks };
    if (review?.rows?.length) {
      dataRef.current = { ...dataRef.current, review: review.rows.slice(0, 80).map(r => ({
        q: r.q, part: r.part ?? null, answer: r.answer ?? '', correct: !!r.correct,
        ...(kind === 'trainer' ? {} : { key: r.correctAnswer ?? '' }) })) };
    }
    setData(dataRef.current);
    dirty.current = true;
    await flush();
    const a = document.createElement('a');
    a.href = api.analysisPdfUrl(kind, refId);
    a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => setPdfBusy(false), 1200);
  }

  // keyboard shortcuts while the selection toolbar is open
  useEffect(() => {
    if (!sel || sel.tooLong || toolMode) return;
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
      const k = e.key.toLowerCase();
      if (k === 't') { e.preventDefault(); setToolMode('translation'); }
      else if (k === 'k') { e.preventDefault(); pendingPair ? completePair() : startKeyword(); }
      else if (k === 'd') { e.preventDefault(); setToolMode('distractor'); }
      else if (k === 'h') { e.preventDefault(); addMark('highlight'); }
      else if (k === 'n') { e.preventDefault(); setToolMode('note'); }
      else if (k === 'escape') closeSel();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- floating positions ----------
  function placeAt(rect) {
    const fr = frameWrapRef.current?.getBoundingClientRect();
    if (!fr || !rect) return null;
    const left = Math.min(Math.max(fr.left + rect.left + rect.width / 2, 170), window.innerWidth - 170);
    const above = fr.top + rect.top - 10;
    const top = above > 120 ? above : fr.top + rect.bottom + 10;
    return { left, top, flip: above <= 120 };
  }

  if (error) {
    return (
      <div className="an-page an-error">
        <Microscope size={32} />
        <p>{error}</p>
        <button className="btn secondary" onClick={() => navigate(-1)}>Go back</button>
      </div>
    );
  }
  if (!src || !data) {
    return <div className="an-page an-loading"><Loader2 className="spin" size={26} /> Opening Analysis Studio…</div>;
  }

  const counts = {
    keywords: data.keywords.length,
    translations: data.marks.filter(m => m.type === 'translation').length,
    distractors: data.marks.filter(m => m.type === 'distractor').length,
    notes: data.marks.filter(m => m.type === 'note' || m.type === 'highlight').length
  };
  const selPos = sel ? placeAt(sel.rect) : null;
  const pop = markPop ? data.marks.find(m => m.id === markPop.id) : null;
  const popPos = markPop ? placeAt(markPop.rect) : null;
  const task = src.task;
  const pending = pendingPair && data.keywords.find(k => k.id === pendingPair.id);

  return (
    <div className={`an-page${panelOpen ? ' panel-open' : ''}`}>
      <header className="an-top">
        <Link to={src.back} className="an-back" title={`Back to ${src.backLabel}`}><ArrowLeft size={18} /></Link>
        <div className="an-title">
          <span className="an-kicker">
            {src.skill === 'listening' ? <Headphones size={12} /> : <BookOpen size={12} />}
            Analysis Studio · {src.sub}
            {task?.position && <> · Task {task.position.index} of {task.position.total}</>}
          </span>
          <strong title={src.title}>{src.title}</strong>
        </div>
        <div className="an-actions">
          <button className={`an-timer${running ? '' : ' paused'}`} onClick={() => setRunning(r => !r)} title={running ? 'Pause the timer' : 'Resume the timer'}>
            {running ? <Pause size={14} /> : <Play size={14} />}<span>{clock(seconds)}</span>
          </button>
          {data.attempt && (
            <span className="an-score official" title="Your real score when you did this test">
              Test: {data.attempt.correct}/{data.attempt.total}{data.attempt.band != null ? ` · ${formatBand(data.attempt.band)}` : ''}
            </span>
          )}
          {data.result && (
            <span className="an-score" title="Your last check in the studio — not saved as a test attempt">
              {data.attempt ? 'Check: ' : ''}{data.result.correct}/{data.result.total}{data.result.band != null && kind === 'test' && !data.attempt ? ` · ${formatBand(data.result.band)}` : ''}
            </span>
          )}
          <button className="btn secondary an-btn" onClick={checkAnswers}><CheckCircle2 size={15} /> <span>Check answers</span></button>
          <button className="btn an-btn" onClick={downloadPdf} disabled={pdfBusy}>
            {pdfBusy ? <Loader2 className="spin" size={15} /> : <Download size={15} />} <span>PDF</span>
          </button>
          <span className={`an-save ${saveState}`}>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved' : saveState === 'saved' ? 'Saved' : ''}</span>
          <button className="an-icon" onClick={() => setShowTip(t => !t)} title="How to use the studio"><HelpCircle size={17} /></button>
          {document.fullscreenEnabled && (
            <button className="an-icon" onClick={toggleFull} title={isFull ? 'Exit full screen (Esc)' : 'Full screen'}>
              {isFull ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          )}
          <button className="an-icon" onClick={() => setPanelOpen(o => !o)} title={panelOpen ? 'Hide the panel' : 'Show the panel'}>
            {panelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
          </button>
        </div>
      </header>

      {src.audio && (
        <div className="audio-bar an-audio">
          <span className="audio-label icon-text"><Headphones size={14} strokeWidth={2.2} /> Recording</span>
          <AudioPlayer src={src.audio} label="Recording" controls />
        </div>
      )}

      {showTip && (
        <div className="an-tip">
          <Info size={15} />
          <span className="an-tip-steps">
            <span><b>1</b> Check your answers in <b>Answers</b> and tag why each mistake happened.</span>
            <span><b>2</b> Select words in the text or questions: <kbd>T</kbd> translate · <kbd>K</kbd> keyword ↔ paraphrase · <kbd>D</kbd> distractor · <kbd>H</kbd> highlight · <kbd>N</kbd> note.</span>
            <span><b>3</b> Send your translations to <b>flashcards</b> and download the <b>PDF</b>. Everything saves automatically.</span>
          </span>
          <button onClick={() => { setShowTip(false); try { localStorage.setItem(TIP_KEY, '1'); } catch { /* ignore */ } }}><X size={14} /></button>
        </div>
      )}
      {pending && (
        <div className="an-pending" style={{ '--pc': pending.color }}>
          <Link2 size={14} />
          <span className="an-pending-text">
            Linking <b className="an-pending-tag">K{data.keywords.indexOf(pending) + 1}</b> — now select the {pendingPair.need === 'p' ? 'words in the text' : 'words in the question'} that match <q>{(pending.question || pending.passage).slice(0, 60)}</q>
          </span>
          <button onClick={() => setPendingPair(null)}>Cancel</button>
        </div>
      )}

      <div className="an-body">
        <div className="an-frame" ref={frameWrapRef}>
          <iframe
            ref={iframeRef}
            title="analysis"
            {...(src.url ? { src: src.url } : { srcDoc: src.html })}
            onLoad={() => setIframeReady(true)}
          />
        </div>

        {panelOpen && (
          <aside className="an-panel">
            <div className="seg-tabs an-tabs">
              {[...(review ? [['answers', 'Answers', ListChecks]] : []), ['keywords', 'Keywords', Link2], ['translations', 'Words', Languages], ['distractors', 'Traps', Ban], ['notes', 'Notes', NotebookPen]].map(([k, l, I]) => (
                <button key={k} className={`seg-tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k)} title={{ translations: 'Translations', distractors: 'Distractors' }[k] || l}>
                  <I size={13} /><span>{l}</span>{counts[k] ? <em>{counts[k]}</em> : null}
                </button>
              ))}
            </div>
            <div className="an-panel-body">
              {tab === 'answers' && review && (
                <AnswerReview partWord={type === 'reading' ? 'Passage' : 'Part'} review={review} onlyWrong={onlyWrong} setOnlyWrong={setOnlyWrong} hideKey={kind === 'trainer'}
                  reasons={data.reasons || {}} onReason={setReason} skill={src.skill}
                  showMarks={showMarks} setShowMarks={setShowMarks}
                  onGoto={q => { send({ cmd: 'goto-q', q }); if (window.innerWidth <= 900) setPanelOpen(false); }} />
              )}
              {tab === 'keywords' && (
                <KeywordTable rows={data.keywords} meta={keywordsMeta} marks={data.marks} onEdit={editKeyword} onDelete={deleteKeyword} onAdd={addKeywordRow} onFocus={focusMark} />
              )}
              {tab === 'translations' && (counts.translations > 0 || data.keywords.some(k => k.translation)) && (
                <button className="btn secondary sm an-to-cards" onClick={translationsToCards} disabled={deckBusy}>
                  {deckBusy ? <Loader2 size={13} className="spin" /> : <Layers size={13} />} Add these words to my flashcards
                </button>
              )}
              {tab === 'translations' && (
                <MarkList marks={data.marks.filter(m => m.type === 'translation')} missing={missing} empty="Select a word or phrase and choose Translate — your translation appears above the words."
                  placeholder="Translation" onEdit={editMark} onDelete={deleteMark} onFocus={focusMark} />
              )}
              {tab === 'distractors' && (
                <MarkList marks={data.marks.filter(m => m.type === 'distractor')} missing={missing}
                  empty={src.skill === 'listening' ? 'Select a wrong option (or the trap words in the transcript) and choose Distractor to cross it out and note why it’s wrong.' : 'Select a wrong option and choose Distractor to cross it out and note why it’s wrong.'}
                  placeholder="Why is it wrong?" onEdit={editMark} onDelete={deleteMark} onFocus={focusMark} />
              )}
              {tab === 'notes' && (
                <>
                  <label className="an-label">My notes</label>
                  <textarea className="an-notes" value={data.notes || ''} placeholder="What did you learn from this test? Patterns, traps, words to remember…"
                    onChange={e => update(d => ({ ...d, notes: e.target.value.slice(0, 20000) }))} />
                  <MarkList marks={data.marks.filter(m => m.type === 'note' || m.type === 'highlight')} missing={missing} empty="" placeholder="Note"
                    onEdit={editMark} onDelete={deleteMark} onFocus={focusMark} />
                </>
              )}
            </div>
            {kind === 'trainer' && task && (
              <div className="an-trainer-nav">
                {task.prev ? <Link className="btn secondary" to={`/trainer/task/${task.prev.id}`}><ChevronLeft size={15} /> Previous</Link> : <span />}
                {task.next ? <Link className="btn" to={`/trainer/task/${task.next.id}`}>Next task <ChevronRight size={15} /></Link>
                  : <Link className="btn secondary" to={src.back}>All {task.qtype} tasks</Link>}
              </div>
            )}
          </aside>
        )}
      </div>

      {sel && selPos && (
        <div className={`an-toolbar${selPos.flip ? ' below' : ''}`} style={{ left: selPos.left, top: selPos.top }} onMouseDown={e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); }}>
          {sel.tooLong ? <span className="an-tb-note">That selection is too long — pick a shorter phrase.</span> : toolMode ? (
            <form className="an-tb-form" onSubmit={e => { e.preventDefault(); saveTool(); }}>
              <input autoFocus value={draftText} onChange={e => setDraftText(e.target.value.slice(0, 300))}
                placeholder={toolMode === 'translation' ? 'Translation…' : toolMode === 'distractor' ? 'Why is it wrong? (optional)' : 'Note…'} />
              <button type="submit" className="an-tb-save" disabled={toolMode === 'translation' && !draftText.trim()}><Check size={15} /></button>
              <button type="button" className="an-tb-x" onClick={() => { setToolMode(null); setDraftText(''); }}><X size={14} /></button>
            </form>
          ) : (
            <>
              <button onClick={() => setToolMode('translation')} title="Translate (T)"><Languages size={15} /> Translate</button>
              {pendingPair
                ? <button className="primary" onClick={completePair}><Link2 size={15} /> Link to K{data.keywords.findIndex(k => k.id === pendingPair.id) + 1}</button>
                : <button onClick={startKeyword} title="Keyword ↔ paraphrase (K)"><Link2 size={15} /> Keyword</button>}
              <button onClick={() => setToolMode('distractor')} title="Distractor (D)"><Ban size={15} /> Distractor</button>
              <button onClick={() => addMark('highlight')} title="Highlight (H)"><Highlighter size={15} /></button>
              <button onClick={() => setToolMode('note')} title="Note (N)"><StickyNote size={15} /></button>
            </>
          )}
        </div>
      )}

      {pop && popPos && (
        <div className={`an-toolbar an-markpop${popPos.flip ? ' below' : ''}`} style={{ left: popPos.left, top: popPos.top }}>
          <span className="an-mp-type">{{ translation: 'Translation', distractor: 'Distractor', note: 'Note', highlight: 'Highlight', pair: keywordsMeta[pop.pair]?.tag || 'Keyword' }[pop.type]}</span>
          {['translation', 'distractor', 'note'].includes(pop.type) && (
            <input value={pop.text || ''} onChange={e => editMark(pop.id, e.target.value.slice(0, 300))} placeholder={pop.type === 'distractor' ? 'Why is it wrong?' : ''} />
          )}
          <button onClick={() => deleteMark(pop.id)} title="Remove"><Trash2 size={14} /></button>
          <button onClick={() => setMarkPop(null)} title="Close"><X size={14} /></button>
        </div>
      )}

      {toast && <div className="an-toast">{toast}</div>}
    </div>
  );
}

function KeywordTable({ rows, meta, marks, onEdit, onDelete, onAdd, onFocus }) {
  return (
    <div className="an-kw">
      {!rows.length && (
        <p className="an-empty">Select a keyword in a question and choose <b>Keyword</b>, then select its synonym or paraphrase in the text. Or add a row and type it yourself.</p>
      )}
      {rows.map(r => {
        const m = meta[r.id] || {};
        const qMark = marks.find(x => x.pair === r.id && x.role === 'q');
        const pMark = marks.find(x => x.pair === r.id && x.role === 'p');
        return (
          <div className="an-kw-row" key={r.id} style={{ '--kc': m.color }}>
            <div className="an-kw-head">
              <span className="an-kw-tag">{m.tag}</span>
              <label>Q<input value={r.q ?? ''} onChange={e => onEdit(r.id, 'q', e.target.value.replace(/[^\d]/g, '').slice(0, 3))} inputMode="numeric" /></label>
              <span className="an-kw-jump">
                {qMark && <button onClick={() => onFocus(qMark.id)}>question</button>}
                {pMark && <button onClick={() => onFocus(pMark.id)}>text</button>}
              </span>
              <button className="an-del" onClick={() => onDelete(r.id)} title="Delete row"><Trash2 size={13} /></button>
            </div>
            <input className="an-kw-in" value={r.question || ''} placeholder="Keyword in the question" onChange={e => onEdit(r.id, 'question', e.target.value.slice(0, 300))} />
            <input className="an-kw-in strong" value={r.passage || ''} placeholder="Synonym / paraphrase in the text" onChange={e => onEdit(r.id, 'passage', e.target.value.slice(0, 300))} />
            <div className="an-kw-two">
              <input className="an-kw-in" value={r.translation || ''} placeholder="Translation" onChange={e => onEdit(r.id, 'translation', e.target.value.slice(0, 300))} />
              <input className="an-kw-in" value={r.note || ''} placeholder="Note" onChange={e => onEdit(r.id, 'note', e.target.value.slice(0, 300))} />
            </div>
          </div>
        );
      })}
      <button className="btn secondary an-add" onClick={onAdd}><Plus size={14} /> Add a row</button>
    </div>
  );
}

function MarkList({ marks, missing, empty, placeholder, onEdit, onDelete, onFocus }) {
  if (!marks.length) return empty ? <p className="an-empty">{empty}</p> : null;
  return (
    <div className="an-marks">
      {marks.map(m => (
        <div className={`an-mark-row t-${m.type}`} key={m.id}>
          <button className="an-quote" onClick={() => onFocus(m.id)} title="Show in the test">
            {m.type === 'highlight' && <Highlighter size={12} />}{m.type === 'note' && <StickyNote size={12} />}
            “{m.quote.length > 90 ? m.quote.slice(0, 90) + '…' : m.quote}”
            {missing.includes(m.id) && <em className="an-missing">not found in this version</em>}
          </button>
          <div className="an-mark-edit">
            {m.type !== 'highlight' && <input value={m.text || ''} placeholder={placeholder} onChange={e => onEdit(m.id, e.target.value.slice(0, 300))} />}
            <button className="an-del" onClick={() => onDelete(m.id)} title="Remove"><Trash2 size={13} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}
