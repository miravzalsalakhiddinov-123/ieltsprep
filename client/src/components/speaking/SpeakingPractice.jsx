import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle, Presentation, MessagesSquare, ArrowRight, ArrowLeft, Play, Pause, SkipForward, RotateCcw,
  Shuffle, Volume2, VolumeX, Check, Timer, X, StickyNote
} from 'lucide-react';
import { api } from '../../api/client';
import { useStudyTimer } from '../../context/StudyTimerContext';

const PARTS = {
  1: { title: 'Part 1', name: 'Introduction & interview', Icon: MessageCircle, blurb: 'Short questions about familiar topics — home, work, hobbies.', times: [20, 25, 30], def: 25 },
  2: { title: 'Part 2', name: 'Long turn', Icon: Presentation, blurb: 'A cue card: 1 minute to prepare, then speak for up to 2 minutes.', prep: 60, talk: 120 },
  3: { title: 'Part 3', name: 'Discussion', Icon: MessagesSquare, blurb: 'Deeper, more abstract questions linked to a theme.', times: [30, 45, 60], def: 45 }
};

const SEEN_KEY = part => `sp-seen-${part}`;
function readSeen(part) { try { return JSON.parse(sessionStorage.getItem(SEEN_KEY(part)) || '[]'); } catch { return []; } }
function addSeen(part, id) { try { const s = [...readSeen(part).filter(x => x !== id), id].slice(-60); sessionStorage.setItem(SEEN_KEY(part), JSON.stringify(s)); } catch { /* ignore */ } }
function readPref(key, def) { try { const v = Number(localStorage.getItem(key)); return v || def; } catch { return def; } }

const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Short tone at each change of question / phase (Web Audio, no files).
function useBeep(enabled) {
  const ctx = useRef(null);
  return useCallback((freq = 880, dur = 0.16) => {
    if (!enabled) return;
    try {
      ctx.current = ctx.current || new (window.AudioContext || window.webkitAudioContext)();
      const c = ctx.current; const o = c.createOscillator(); const g = c.createGain();
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.18, c.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
      o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + dur + 0.02);
    } catch { /* audio not available */ }
  }, [enabled]);
}

// Countdown that survives re-renders; `key` restarts it.
function useCountdown(totalMs, running, onDone, resetKey) {
  const [left, setLeft] = useState(totalMs);
  const leftRef = useRef(totalMs);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => { leftRef.current = totalMs; setLeft(totalMs); }, [totalMs, resetKey]);
  useEffect(() => {
    if (!running) return undefined;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      leftRef.current -= now - last; last = now;
      if (leftRef.current <= 0) { leftRef.current = 0; setLeft(0); clearInterval(id); doneRef.current?.(); return; }
      setLeft(leftRef.current);
    }, 100);
    return () => clearInterval(id);
  }, [running, totalMs, resetKey]);
  return left;
}

function Ring({ left, total, label, tone }) {
  const r = 70; const c = 2 * Math.PI * r;
  const frac = total ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className={`sp-ring ${tone || ''}${left <= 5000 && left > 0 ? ' urgent' : ''}`}>
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <circle cx="80" cy="80" r={r} className="sp-ring-track" />
        <circle cx="80" cy="80" r={r} className="sp-ring-bar" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
      </svg>
      <div className="sp-ring-text">
        <div className="sp-ring-time">{fmt(left)}</div>
        {label && <div className="sp-ring-label">{label}</div>}
      </div>
    </div>
  );
}

// ---------- step 1: choose a part ----------
function PartChooser({ counts, onPick }) {
  return (
    <div>
      <div className="sp-intro">
        <h3 style={{ margin: 0 }}>Speaking practice</h3>
        <p className="card-sub" style={{ margin: '4px 0 0' }}>Pick a part — you get a random topic and a timer, just like the real test. Nothing is recorded: speak out loud and focus on fluency.</p>
      </div>
      <div className="sp-parts">
        {[1, 2, 3].map(p => {
          const m = PARTS[p]; const n = counts?.[p];
          return (
            <button type="button" key={p} className="sp-part" onClick={() => onPick(p)} disabled={counts && !n}>
              <span className="sp-part-icon"><m.Icon size={22} strokeWidth={2} /></span>
              <span className="sp-part-kicker">{m.title}</span>
              <span className="sp-part-name">{m.name}</span>
              <span className="sp-part-blurb">{m.blurb}</span>
              <span className="sp-part-foot">
                <span className="hub-card-badge">{counts == null ? '…' : n ? `${n} topic${n === 1 ? '' : 's'}` : 'No topics yet'}</span>
                {!!n && <ArrowRight size={16} strokeWidth={2.2} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- step 2: settings ----------
function Settings({ part, seconds, setSeconds, sound, setSound, onStart, onBack, busy }) {
  const m = PARTS[part];
  return (
    <div className="card sp-settings">
      <button type="button" className="back-link" onClick={onBack}><ArrowLeft size={14} strokeWidth={2.2} /> Choose another part</button>
      <div className="sp-settings-head">
        <span className="sp-part-icon"><m.Icon size={22} strokeWidth={2} /></span>
        <div>
          <div className="sp-part-kicker">{m.title}</div>
          <h3 style={{ margin: 0 }}>{m.name}</h3>
        </div>
      </div>
      {part === 2 ? (
        <div className="sp-rules">
          <div><b>1:00</b><span>to prepare — make notes</span></div>
          <div><b>2:00</b><span>to speak about the topic</span></div>
        </div>
      ) : (
        <div className="field" style={{ marginBottom: 14 }}>
          <label>Time for each answer</label>
          <div className="sp-chips">
            {m.times.map(t => (
              <button type="button" key={t} className={`sp-chip${seconds === t ? ' on' : ''}`} onClick={() => setSeconds(t)}>{t} sec</button>
            ))}
          </div>
          <div className="field-hint">When the time is up, the next question appears automatically. You can also move on early.</div>
        </div>
      )}
      <label className="sp-toggle">
        <input type="checkbox" checked={sound} onChange={e => setSound(e.target.checked)} />
        {sound ? <Volume2 size={15} /> : <VolumeX size={15} />} Sound signal when time changes
      </label>
      <button className="btn sp-start" onClick={onStart} disabled={busy}><Shuffle size={16} strokeWidth={2.2} /> Get a random topic</button>
    </div>
  );
}

// ---------- step 3a: Part 1 / Part 3 runner ----------
function QuestionRunner({ topic, seconds, beep, onFinish, onExit, onActive }) {
  const qs = topic.questions || [];
  const [idx, setIdx] = useState(-1); // -1 = get ready
  const [paused, setPaused] = useState(false);
  const total = idx < 0 ? 3000 : seconds * 1000;
  const next = useCallback(() => {
    if (idx + 1 >= qs.length) { beep(660, 0.3); onFinish(qs.length); return; }
    beep(idx < 0 ? 990 : 880);
    setIdx(i => i + 1);
  }, [idx, qs.length, beep, onFinish]);
  const left = useCountdown(total, !paused, next, idx);
  useEffect(() => { onActive(!paused && idx >= 0); }, [paused, idx, onActive]);

  useEffect(() => {
    const h = e => {
      if (e.target.closest('input, textarea')) return;
      if (e.code === 'Space') { e.preventDefault(); setPaused(p => !p); }
      if (e.code === 'ArrowRight' && idx >= 0) next();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [next, idx]);

  return (
    <div className="card sp-stage">
      <div className="sp-stage-top">
        <span className="badge accent">Part {topic.part}</span>
        <span className="sp-topic">{topic.title}</span>
        <button type="button" className="cadm-mini" onClick={onExit} aria-label="Stop practice" title="Stop"><X size={15} /></button>
      </div>
      <div className="sp-progress">
        {qs.map((_, i) => <span key={i} className={i < idx ? 'done' : i === idx ? 'cur' : ''} />)}
      </div>
      {idx < 0 ? (
        <div className="sp-center">
          <div className="sp-ready">Get ready…</div>
          <div className="sp-ready-num">{Math.max(1, Math.ceil(left / 1000))}</div>
          <div className="card-sub" style={{ margin: 0 }}>{qs.length} questions · {seconds} seconds each</div>
        </div>
      ) : (
        <div className="sp-center">
          <div className="sp-qnum">Question {idx + 1} of {qs.length}</div>
          <div className="sp-question" key={idx}>{qs[idx]}</div>
          <Ring left={left} total={total} label={paused ? 'Paused' : 'Answer'} />
        </div>
      )}
      <div className="sp-controls">
        <button className="btn secondary" onClick={() => setPaused(p => !p)}>{paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}</button>
        <button className="btn" onClick={next}>{idx + 1 >= qs.length ? <><Check size={15} /> Finish</> : <><SkipForward size={15} /> {idx < 0 ? 'Start now' : 'Next question'}</>}</button>
      </div>
      <div className="sp-keys">Space — pause · → — next question</div>
    </div>
  );
}

// ---------- step 3b: Part 2 runner ----------
function CueCardRunner({ topic, beep, onFinish, onExit, onActive }) {
  const [phase, setPhase] = useState('prep'); // prep | talk | followup
  const [paused, setPaused] = useState(false);
  const [notes, setNotes] = useState('');
  const total = phase === 'prep' ? PARTS[2].prep * 1000 : PARTS[2].talk * 1000;
  const advance = useCallback(() => {
    if (phase === 'prep') { beep(990, 0.25); setPhase('talk'); setPaused(false); return; }
    beep(660, 0.35);
    if (phase === 'talk' && topic.questions?.length) setPhase('followup');
    else onFinish(1);
  }, [phase, beep, topic.questions, onFinish]);
  const left = useCountdown(total, !paused && phase !== 'followup', advance, phase);
  useEffect(() => { onActive(!paused && phase !== 'followup'); }, [paused, phase, onActive]);

  useEffect(() => {
    const h = e => {
      if (e.target.closest('input, textarea')) return;
      if (e.code === 'Space') { e.preventDefault(); setPaused(p => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className="card sp-stage">
      <div className="sp-stage-top">
        <span className="badge accent">Part 2</span>
        <span className="sp-topic">{phase === 'prep' ? 'Preparation — 1 minute' : phase === 'talk' ? 'Speak now — up to 2 minutes' : 'Rounding-off question'}</span>
        <button type="button" className="cadm-mini" onClick={onExit} aria-label="Stop practice" title="Stop"><X size={15} /></button>
      </div>
      <div className="sp-cue-layout">
        <div className="sp-cue">
          <div className="sp-cue-title">{topic.title}</div>
          {topic.cue_points?.length > 0 && (
            <>
              <div className="sp-cue-say">You should say:</div>
              <ul>{topic.cue_points.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </>
          )}
          {phase !== 'followup' && (
            <div className="sp-notes">
              <div className="sp-notes-head"><StickyNote size={13} /> Your notes {phase === 'talk' && <span>(look at them while you speak)</span>}</div>
              <textarea className="input" rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Key words only — like the paper you get in the exam" readOnly={phase === 'talk'} />
            </div>
          )}
          {phase === 'followup' && (
            <div className="sp-followup">{topic.questions.map((q, i) => <div key={i} className="sp-question small">{q}</div>)}</div>
          )}
        </div>
        <div className="sp-center" style={{ padding: '10px 0' }}>
          {phase === 'followup' ? (
            <div className="card-sub" style={{ textAlign: 'center', maxWidth: 240 }}>Answer briefly, in a sentence or two — then finish.</div>
          ) : (
            <Ring left={left} total={total} label={paused ? 'Paused' : phase === 'prep' ? 'Prepare' : 'Speak'} tone={phase === 'prep' ? 'prep' : ''} />
          )}
        </div>
      </div>
      <div className="sp-controls">
        {phase !== 'followup' && <button className="btn secondary" onClick={() => setPaused(p => !p)}>{paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}</button>}
        {phase === 'prep' && <button className="btn" onClick={advance}><Play size={15} /> Start speaking now</button>}
        {phase === 'talk' && <button className="btn" onClick={advance}><Check size={15} /> I've finished</button>}
        {phase === 'followup' && <button className="btn" onClick={() => onFinish(1)}><Check size={15} /> Finish</button>}
      </div>
      <div className="sp-keys">Space — pause</div>
    </div>
  );
}

// ---------- main ----------
export default function SpeakingPractice() {
  const timer = useStudyTimer();
  const [counts, setCounts] = useState(null);
  const [part, setPart] = useState(null);
  const [stage, setStage] = useState('choose'); // choose | settings | run | done
  const [topic, setTopic] = useState(null);
  const [runKey, setRunKey] = useState(0);
  const [seconds, setSecondsState] = useState(25);
  const [sound, setSoundState] = useState(() => { try { return localStorage.getItem('sp-sound') !== '0'; } catch { return true; } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const beep = useBeep(sound);

  // Practice time counts toward the study report (as Speaking) unless a Pomodoro block is already counting it.
  const activeMs = useRef(0);
  const activeSince = useRef(null);
  const setActive = useCallback(on => {
    if (on && activeSince.current == null) activeSince.current = Date.now();
    if (!on && activeSince.current != null) { activeMs.current += Date.now() - activeSince.current; activeSince.current = null; }
  }, []);
  const flushTime = useCallback(() => {
    setActive(false);
    const secs = Math.round(activeMs.current / 1000);
    activeMs.current = 0;
    if (secs >= 60 && !(timer?.running && timer.mode === 'focus')) {
      api.logStudySession({ skill: 'speaking', seconds: Math.min(secs, 14400), ended_at: new Date().toISOString() }).catch(() => {});
    }
  }, [setActive, timer]);
  useEffect(() => () => flushTime(), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { api.speakingPracticeParts().then(setCounts).catch(() => setCounts({ 1: 0, 2: 0, 3: 0 })); }, []);

  const setSeconds = v => { setSecondsState(v); try { localStorage.setItem(`sp-secs-${part}`, String(v)); } catch { /* ignore */ } };
  const setSound = v => { setSoundState(v); try { localStorage.setItem('sp-sound', v ? '1' : '0'); } catch { /* ignore */ } };

  function pick(p) {
    setPart(p); setError('');
    if (p !== 2) setSecondsState(readPref(`sp-secs-${p}`, PARTS[p].def));
    setStage('settings');
  }

  async function newTopic() {
    setBusy(true); setError('');
    try {
      const t = await api.randomSpeakingTopic(part, readSeen(part));
      addSeen(part, t.id);
      setTopic(t); setRunKey(k => k + 1); setStage('run'); setResult(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function repeat() { setRunKey(k => k + 1); setStage('run'); setResult(null); }
  const finish = useCallback(n => { flushTime(); setResult({ answered: n }); setStage('done'); }, [flushTime]);
  function exit() { flushTime(); setStage('settings'); }

  return (
    <div className="sp">
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
      {stage === 'choose' && <PartChooser counts={counts} onPick={pick} />}
      {stage === 'settings' && (
        <Settings part={part} seconds={seconds} setSeconds={setSeconds} sound={sound} setSound={setSound}
          onStart={newTopic} onBack={() => setStage('choose')} busy={busy} />
      )}
      {stage === 'run' && topic && (topic.part === 2
        ? <CueCardRunner key={runKey} topic={topic} beep={beep} onFinish={finish} onExit={exit} onActive={setActive} />
        : <QuestionRunner key={runKey} topic={topic} seconds={seconds} beep={beep} onFinish={finish} onExit={exit} onActive={setActive} />)}
      {stage === 'done' && topic && (
        <div className="card sp-stage sp-done">
          <div className="sp-done-icon"><Check size={28} strokeWidth={2.6} /></div>
          <h3 style={{ margin: '0 0 4px' }}>Well done!</h3>
          <div className="card-sub" style={{ margin: 0 }}>Part {topic.part} · {topic.title}</div>
          {topic.part !== 2 && <div className="card-sub" style={{ margin: '4px 0 0' }}>{result?.answered} questions · {seconds} seconds each</div>}
          <div className="sp-controls" style={{ marginTop: 18 }}>
            <button className="btn secondary" onClick={repeat}><RotateCcw size={15} /> Same topic again</button>
            <button className="btn" onClick={newTopic} disabled={busy}><Shuffle size={15} /> Next random topic</button>
          </div>
          <button type="button" className="back-link" style={{ marginTop: 14 }} onClick={() => setStage('choose')}><Timer size={13} /> Change part or timer</button>
        </div>
      )}
    </div>
  );
}
