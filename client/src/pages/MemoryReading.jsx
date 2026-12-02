import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Brain, Play, Pause, EyeOff, PenLine, RotateCcw, Gauge, Shuffle, ArrowRightLeft, Check, Timer, Sparkles, Zap
} from 'lucide-react';
import { api } from '../api/client';
import { useStudyTimer, fmtClock } from '../context/StudyTimerContext';

// Memory reading: read the text, watch it fade away, then write down what you
// remember and compare. No marking, nothing saved on the server — only the
// student's personal best is kept in this browser.

const SPEEDS = [
  { key: 'slow', label: 'Slow', wpm: 120 },
  { key: 'normal', label: 'Normal', wpm: 170 },
  { key: 'fast', label: 'Fast', wpm: 230 }
];
const MODES = [
  { key: 'order', label: 'From the start', Icon: ArrowRightLeft, hint: 'Words vanish in reading order, chasing you to the end.' },
  { key: 'random', label: 'Random words', Icon: Shuffle, hint: 'Words vanish all over the text until nothing is left.' }
];

const STOP = new Set(('a an the and or but if then so to of in on at by for with from as is are was were be been being it its this that these those there their they them he she his her we our you your i me my not no do does did have has had will would can could should may might must also than which who whom what when where why how into about over under up down out more most very just such only own same other some any each both few all one'.split(' ')));
const norm = w => w.toLowerCase().replace(/[’']/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '').replace(/'s$/, '');
const stem = w => w.replace(/(ies)$/, 'y').replace(/(ing|edly|ed|es|ly|s)$/, '') || w;
const isKey = w => w && !STOP.has(w) && (w.length >= 3 || /\d/.test(w));

function tokenize(body) {
  // paragraphs -> tokens { w: display text, n: normalised, i: word index }
  let i = 0;
  return String(body || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p =>
    (p.match(/\S+/g) || []).map(w => ({ w, n: norm(w), i: i++ })));
}

function useCountdown(totalMs, running, onDone, resetKey) {
  const [left, setLeft] = useState(totalMs);
  const leftRef = useRef(totalMs);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { leftRef.current = totalMs; setLeft(totalMs); }, [totalMs, resetKey]);
  useEffect(() => {
    if (!running) return undefined;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      leftRef.current -= now - last; last = now;
      if (leftRef.current <= 0) { leftRef.current = 0; setLeft(0); clearInterval(id); done.current?.(); return; }
      setLeft(leftRef.current);
    }, 80);
    return () => clearInterval(id);
  }, [running, totalMs, resetKey]);
  return left;
}

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }
};
export function memoryStats(id) { return store.get(`mr-stats-${id}`, null); }

export default function MemoryReading({ backTo = '/practice?skill=reading' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const timer = useStudyTimer();
  const [text, setText] = useState(null);
  const [error, setError] = useState('');
  const [speed, setSpeed] = useState(() => store.get('mr-speed', 'normal'));
  const [mode, setMode] = useState(() => store.get('mr-mode', 'order'));
  const [phase, setPhase] = useState('setup'); // setup | read | fade | recall | compare
  const [paused, setPaused] = useState(false);
  const [round, setRound] = useState(0);
  const [recall, setRecall] = useState('');
  const [hiddenUpTo, setHiddenUpTo] = useState(0); // how many words have vanished
  const recallStart = useRef(0);
  const [recallSecs, setRecallSecs] = useState(0);
  const activeMs = useRef(0);
  const activeSince = useRef(null);

  useEffect(() => { api.getMemoryText(id).then(setText).catch(e => setError(e.message)); }, [id]);
  useEffect(() => store.set('mr-speed', speed), [speed]);
  useEffect(() => store.set('mr-mode', mode), [mode]);

  const paras = useMemo(() => tokenize(text?.body), [text]);
  const flat = useMemo(() => paras.flat(), [paras]);
  const total = flat.length;
  const wpm = SPEEDS.find(s => s.key === speed)?.wpm || 170;
  const readMs = Math.max(15000, Math.round((total / wpm) * 60000));
  const fadeMs = Math.max(12000, Math.round(readMs * 0.8));
  // Order in which words disappear.
  const order = useMemo(() => {
    const idx = flat.map(t => t.i);
    if (mode === 'random') {
      for (let k = idx.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [idx[k], idx[j]] = [idx[j], idx[k]]; }
    }
    return idx;
  }, [flat, mode, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const rank = useMemo(() => { const r = new Array(order.length); order.forEach((w, k) => { r[w] = k; }); return r; }, [order]);

  // Study time (as Reading) — counted while reading, fading and writing.
  const setActive = useCallback(on => {
    if (on && activeSince.current == null) activeSince.current = Date.now();
    if (!on && activeSince.current != null) { activeMs.current += Date.now() - activeSince.current; activeSince.current = null; }
  }, []);
  const flushTime = useCallback(() => {
    setActive(false);
    const secs = Math.round(activeMs.current / 1000);
    activeMs.current = 0;
    if (secs >= 60 && !(timer?.running && timer.mode === 'focus')) {
      api.logStudySession({ skill: 'reading', seconds: Math.min(secs, 14400), ended_at: new Date().toISOString() }).catch(() => {});
    }
  }, [setActive, timer]);
  useEffect(() => () => flushTime(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setActive(['read', 'fade', 'recall'].includes(phase) && !paused); }, [phase, paused, setActive]);

  const start = () => { setRecall(''); setHiddenUpTo(0); setPaused(false); setRound(r => r + 1); setPhase('read'); window.scrollTo({ top: 0 }); };
  const toRecall = useCallback(() => { setHiddenUpTo(total); setPaused(false); setPhase('recall'); setRecallSecs(0); recallStart.current = Date.now(); }, [total]);

  const readLeft = useCountdown(readMs, phase === 'read' && !paused, () => setPhase('fade'), `r${round}`);
  const fadeLeft = useCountdown(fadeMs, phase === 'fade' && !paused, toRecall, `f${round}`);
  useEffect(() => {
    if (phase !== 'fade') return;
    setHiddenUpTo(Math.min(total, Math.floor(((fadeMs - fadeLeft) / fadeMs) * total)));
  }, [fadeLeft, phase, fadeMs, total]);

  useEffect(() => {
    if (phase !== 'recall') return undefined;
    const t = setInterval(() => setRecallSecs(Math.round((Date.now() - recallStart.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    const h = e => {
      if (e.target.closest('input, textarea')) return;
      if (e.code === 'Space' && (phase === 'read' || phase === 'fade')) { e.preventDefault(); setPaused(p => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [phase]);

  // ---- comparison ----
  const result = useMemo(() => {
    if (phase !== 'compare') return null;
    const keys = new Map(); // stem -> first original form
    flat.forEach(t => { if (isKey(t.n) && !keys.has(stem(t.n))) keys.set(stem(t.n), t.n); });
    const written = new Set((recall.match(/\S+/g) || []).map(norm).filter(Boolean).map(stem));
    const got = [...keys.keys()].filter(k => written.has(k));
    const pct = keys.size ? Math.round((got.length / keys.size) * 100) : 0;
    return { keys, written, got: new Set(got), pct, wordsWritten: (recall.match(/\S+/g) || []).length };
  }, [phase, flat, recall]);

  function compare() {
    setPhase('compare');
    flushTime();
  }
  useEffect(() => {
    if (!result || !text) return;
    const prev = memoryStats(text.id) || { tries: 0, best: 0 };
    store.set(`mr-stats-${text.id}`, { tries: prev.tries + 1, best: Math.max(prev.best, result.pct), last: result.pct, at: Date.now() });
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  function harder() {
    const i = SPEEDS.findIndex(s => s.key === speed);
    if (i < SPEEDS.length - 1) setSpeed(SPEEDS[i + 1].key); else setMode('random');
    setTimeout(start, 0);
  }

  if (error) return <div className="card"><div className="error-text">{error}</div><button className="back-link" onClick={() => navigate(backTo)}><ArrowLeft size={14} /> Reading</button></div>;
  if (!text) return <div className="mr-page"><div className="test-item-skeleton" style={{ height: 380 }} /></div>;

  const stats = memoryStats(text.id);
  const progress = phase === 'read' ? 1 - readLeft / readMs : phase === 'fade' ? 1 - fadeLeft / fadeMs : 1;

  return (
    <div className="mr-page">
      <button type="button" className="back-link" onClick={() => { flushTime(); navigate(backTo); }}><ArrowLeft size={14} strokeWidth={2.2} /> Reading</button>

      <header className="mr-head">
        <span className="mr-head-icon"><Brain size={22} strokeWidth={2} /></span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="mr-kicker">Memory reading{text.level ? ` · ${text.level}` : ''}</div>
          <h1 className="mr-title">{text.title}</h1>
          <div className="mr-meta">{total} words · about {Math.max(1, Math.round(total / wpm))} min to read{stats ? ` · practised ${stats.tries}× · best ${stats.best}%` : ''}</div>
        </div>
      </header>

      {phase === 'setup' && (
        <div className="card mr-setup">
          <ol className="mr-steps">
            <li><b>Read</b> the text carefully — try to remember the main idea, names, numbers and details.</li>
            <li><b>Keep reading</b> while the words disappear one by one.</li>
            <li><b>Write down</b> everything you remember, in your own words or exactly.</li>
            <li><b>Compare</b> with the original. Can't remember? Start again — there are no right or wrong answers.</li>
          </ol>
          <div className="mr-options">
            <div className="field" style={{ margin: 0 }}>
              <label><Gauge size={13} style={{ verticalAlign: -2 }} /> Reading speed</label>
              <div className="sp-chips">
                {SPEEDS.map(s => <button type="button" key={s.key} className={`sp-chip${speed === s.key ? ' on' : ''}`} onClick={() => setSpeed(s.key)}>{s.label}<small>{s.wpm} wpm</small></button>)}
              </div>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label><EyeOff size={13} style={{ verticalAlign: -2 }} /> How the text disappears</label>
              <div className="sp-chips">
                {MODES.map(m => <button type="button" key={m.key} className={`sp-chip${mode === m.key ? ' on' : ''}`} onClick={() => setMode(m.key)}><m.Icon size={14} /> {m.label}</button>)}
              </div>
              <div className="field-hint">{MODES.find(m => m.key === mode).hint}</div>
            </div>
          </div>
          <div className="mr-timing">
            <span><Timer size={13} /> {fmtClock(readMs)} to read</span>
            <span><EyeOff size={13} /> {fmtClock(fadeMs)} while it fades</span>
          </div>
          <button className="btn mr-start" onClick={start}><Play size={16} /> Start reading</button>
        </div>
      )}

      {(phase === 'read' || phase === 'fade') && (
        <div className="card mr-stage">
          <div className="mr-bar">
            <span className={`mr-phase ${phase}`}>{phase === 'read' ? <><Play size={12} /> Read</> : <><EyeOff size={12} /> Fading</>}</span>
            <div className="mr-track"><span style={{ width: `${progress * 100}%` }} /></div>
            <span className="mr-time">{fmtClock(phase === 'read' ? readLeft : fadeLeft)}</span>
          </div>
          <div className={`mr-text${paused ? ' paused' : ''}`} aria-live="off">
            {paras.map((p, pi) => (
              <p key={pi}>
                {p.map(t => <span key={t.i} className={phase === 'fade' && rank[t.i] < hiddenUpTo ? 'gone' : ''}>{t.w} </span>)}
              </p>
            ))}
            {paused && <div className="mr-paused"><Pause size={18} /> Paused</div>}
          </div>
          <div className="sp-controls">
            <button className="btn secondary" onClick={() => setPaused(p => !p)}>{paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}</button>
            {phase === 'read'
              ? <button className="btn" onClick={() => { setPaused(false); setPhase('fade'); }}><EyeOff size={15} /> Start fading now</button>
              : <button className="btn" onClick={toRecall}><PenLine size={15} /> I'm ready to write</button>}
          </div>
          <div className="sp-keys">Space — pause</div>
        </div>
      )}

      {phase === 'recall' && (
        <div className="card mr-stage">
          <div className="mr-bar">
            <span className="mr-phase recall"><PenLine size={12} /> Write</span>
            <span className="mr-recall-hint">The text is gone. Write down everything you remember about it.</span>
            <span className="mr-time">{fmtClock(recallSecs * 1000)}</span>
          </div>
          <textarea className="input mr-recall" autoFocus value={recall} onChange={e => setRecall(e.target.value)}
            placeholder="What was the text about? Who, what, where, when, how many…? Any detail counts." spellCheck />
          <div className="mr-recall-foot">
            <span>{(recall.match(/\S+/g) || []).length} words</span>
          </div>
          <div className="sp-controls">
            <button className="btn secondary" onClick={start}><RotateCcw size={15} /> I can't remember — read again</button>
            <button className="btn" onClick={compare} disabled={!recall.trim()}><Check size={15} /> Compare with the text</button>
          </div>
        </div>
      )}

      {phase === 'compare' && result && (
        <>
          <div className="card mr-result">
            <div className="mr-score">
              <div className="mr-score-ring" style={{ '--p': result.pct }}><span>{result.pct}%</span></div>
              <div>
                <div className="mr-score-title">{result.pct >= 50 ? 'Excellent memory!' : result.pct >= 25 ? 'Good — try again to catch more details' : 'Read it once more and focus on the key facts'}</div>
                <div className="card-sub" style={{ margin: '3px 0 0' }}>
                  You used {result.got.size} of {result.keys.size} key words from the text · {result.wordsWritten} words written in {fmtClock(recallSecs * 1000)}.
                  This is just for practice — there's no right or wrong answer.
                </div>
              </div>
            </div>
            <div className="sp-controls" style={{ justifyContent: 'flex-start', marginTop: 14 }}>
              <button className="btn" onClick={start}><RotateCcw size={15} /> Try again</button>
              <button className="btn secondary" onClick={harder}><Zap size={15} /> Try it harder</button>
              <button className="btn secondary" onClick={() => navigate(backTo)}>Back to Reading</button>
            </div>
          </div>
          <div className="mr-compare">
            <section className="card">
              <div className="sv-label"><Sparkles size={14} /> The original text</div>
              <div className="mr-text compare">
                {paras.map((p, pi) => (
                  <p key={pi}>{p.map(t => {
                    const key = isKey(t.n); const hit = key && result.got.has(stem(t.n));
                    return <span key={t.i} className={key ? (hit ? 'hit' : 'miss') : ''}>{t.w} </span>;
                  })}</p>
                ))}
              </div>
              <div className="mr-legend"><span className="hit">remembered</span><span className="miss">missed</span></div>
            </section>
            <section className="card">
              <div className="sv-label"><PenLine size={14} /> What you wrote</div>
              <div className="mr-written">{recall}</div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
