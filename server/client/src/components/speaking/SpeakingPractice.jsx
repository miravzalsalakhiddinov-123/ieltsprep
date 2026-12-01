import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MessageCircle, Presentation, MessagesSquare, ArrowRight, ArrowLeft, Play, Pause, SkipForward, RotateCcw,
  Shuffle, Volume2, VolumeX, Check, Timer, X, StickyNote, Maximize2, Minimize2, Hourglass, Mic, Trash2, Download
} from 'lucide-react';
import { api } from '../../api/client';
import { useStudyTimer, fmtClock } from '../../context/StudyTimerContext';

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


// ---------- local answer recording ----------
// Records each answer with the microphone and keeps it only in this browser
// tab (blob URLs in memory). Nothing is uploaded; recordings are deleted when
// the student deletes them, starts another topic, leaves practice or closes the page.
function useLocalRecorder() {
  const stream = useRef(null);
  const mr = useRef(null);
  const cur = useRef(null); // { label, started, pausedMs, pausedAt }
  const [recs, setRecs] = useState([]);
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const recsRef = useRef([]);
  recsRef.current = recs;

  const ensure = useCallback(async () => {
    if (stream.current) return true;
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('unsupported');
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      return true;
    } catch (e) {
      setError(e.message === 'unsupported' ? 'This browser can’t record audio.' : 'Microphone access was blocked — practising without recording.');
      return false;
    }
  }, []);

  const stop = useCallback(() => {
    const m = mr.current; const c = cur.current;
    mr.current = null; cur.current = null; setLive(false);
    if (!m || m.state === 'inactive') return;
    const chunks = m._chunks;
    m.onstop = () => {
      if (!chunks.length) return;
      const blob = new Blob(chunks, { type: m.mimeType || 'audio/webm' });
      const secs = Math.max(1, Math.round((Date.now() - c.started - c.pausedMs - (c.pausedAt ? Date.now() - c.pausedAt : 0)) / 1000));
      setRecs(r => [...r, { id: `${Date.now()}-${Math.random()}`, label: c.label, url: URL.createObjectURL(blob), secs, type: blob.type }]);
    };
    try { m.stop(); } catch { /* ignore */ }
  }, []);

  // slot: { key, label } while an answer is being given, null otherwise.
  const setSlot = useCallback(slot => {
    stop();
    if (!slot || !stream.current) return;
    try {
      const m = new MediaRecorder(stream.current);
      m._chunks = [];
      m.ondataavailable = e => { if (e.data && e.data.size) m._chunks.push(e.data); };
      m.start(1000);
      mr.current = m; cur.current = { label: slot.label, started: Date.now(), pausedMs: 0, pausedAt: null };
      setLive(true);
    } catch { /* recording not possible */ }
  }, [stop]);

  const setPaused = useCallback(p => {
    const m = mr.current; const c = cur.current;
    if (!m || !c) return;
    try {
      if (p && m.state === 'recording') { m.pause(); c.pausedAt = Date.now(); setLive(false); }
      if (!p && m.state === 'paused') { m.resume(); c.pausedMs += Date.now() - (c.pausedAt || Date.now()); c.pausedAt = null; setLive(true); }
    } catch { /* ignore */ }
  }, []);

  const remove = useCallback(id => setRecs(r => r.filter(x => { if (x.id === id) { URL.revokeObjectURL(x.url); return false; } return true; })), []);
  const clear = useCallback(() => { recsRef.current.forEach(x => URL.revokeObjectURL(x.url)); setRecs([]); }, []);
  const release = useCallback(() => {
    stop();
    if (stream.current) { stream.current.getTracks().forEach(t => t.stop()); stream.current = null; }
  }, [stop]);
  useEffect(() => () => { release(); recsRef.current.forEach(x => URL.revokeObjectURL(x.url)); }, [release]);

  return { recs, live, error, ensure, setSlot, setPaused, remove, clear, release };
}

// Chrome's MediaRecorder WebM files have no duration until the end is reached;
// seek far once so the player shows the length and the seek bar works.
function RecAudio({ src }) {
  const ref = useRef(null);
  useEffect(() => {
    const a = ref.current; if (!a) return undefined;
    const fix = () => {
      if (a.duration !== Infinity) return;
      const back = () => { a.removeEventListener('timeupdate', back); a.currentTime = 0; };
      a.addEventListener('timeupdate', back);
      a.currentTime = 1e101;
    };
    a.addEventListener('loadedmetadata', fix);
    return () => a.removeEventListener('loadedmetadata', fix);
  }, [src]);
  return <audio ref={ref} controls preload="metadata" src={src} />;
}

function Recordings({ rec }) {
  if (!rec.recs.length) return null;
  const ext = t => (/mp4|aac/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : 'webm');
  return (
    <div className="sp-recs">
      <div className="sp-recs-head">
        <span><Mic size={14} /> Listen to yourself</span>
        <button type="button" className="sp-recs-clear" onClick={rec.clear}><Trash2 size={13} /> Delete all</button>
      </div>
      <div className="sp-recs-note">Saved only in this browser — nothing is uploaded. Recordings are deleted when you start another topic or leave practice.</div>
      {rec.recs.map((r, i) => (
        <div className="sp-rec" key={r.id}>
          <div className="sp-rec-label"><span className="sp-rec-num">{i + 1}</span><span>{r.label}</span></div>
          <div className="sp-rec-row">
            <RecAudio src={r.url} />
            <a className="cadm-mini" href={r.url} download={`speaking-answer-${i + 1}.${ext(r.type)}`} title="Save to this device" aria-label="Download"><Download size={13} /></a>
            <button type="button" className="cadm-mini danger" onClick={() => rec.remove(r.id)} title="Delete" aria-label="Delete"><Trash2 size={13} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- step 1: choose a part ----------
function PartChooser({ counts, onPick }) {
  return (
    <div>
      <div className="sp-intro">
        <h3 style={{ margin: 0 }}>Speaking practice</h3>
        <p className="card-sub" style={{ margin: '4px 0 0' }}>Pick a part — you get a random topic and a timer, just like the real test. Speak out loud and focus on fluency; you can record yourself to listen back (kept only on your device).</p>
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
function Settings({ part, seconds, setSeconds, sound, setSound, prefs, setPref, onStart, onBack, busy }) {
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
          <div className="field-hint">Each question: 5 seconds to read it, then your answer time. The next question appears automatically — or move on early.</div>
        </div>
      )}
      <label className="sp-toggle">
        <input type="checkbox" checked={sound} onChange={e => setSound(e.target.checked)} />
        {sound ? <Volume2 size={15} /> : <VolumeX size={15} />} Sound signal when time changes
      </label>
      <label className="sp-toggle">
        <input type="checkbox" checked={prefs.focus} onChange={e => setPref('focus', e.target.checked)} />
        <Maximize2 size={15} /> Full-screen focus mode
      </label>
      <label className="sp-toggle">
        <input type="checkbox" checked={prefs.pomodoro} onChange={e => setPref('pomodoro', e.target.checked)} />
        <Timer size={15} /> Start the Pomodoro timer automatically
      </label>
      <label className="sp-toggle">
        <input type="checkbox" checked={prefs.record} onChange={e => setPref('record', e.target.checked)} />
        <Mic size={15} /> Record my answers to listen back <span className="sp-toggle-note">only on this device, never uploaded</span>
      </label>
      <button className="btn sp-start" onClick={onStart} disabled={busy}><Shuffle size={16} strokeWidth={2.2} /> Get a random topic</button>
    </div>
  );
}

// ---------- step 3a: Part 1 / Part 3 runner ----------
const READ_MS = 5000; // time to read each question before the answer timer starts

function QuestionRunner({ topic, seconds, beep, onFinish, onExit, onActive, focusBtn, rec }) {
  const qs = topic.questions || [];
  const [step, setStep] = useState({ idx: 0, phase: 'read' });
  const [paused, setPaused] = useState(false);
  const { idx, phase } = step;
  const total = phase === 'read' ? READ_MS : seconds * 1000;
  const last = idx + 1 >= qs.length;

  // read → answer → next question's read … → finish
  const advance = useCallback(() => {
    if (phase === 'read') { beep(990, 0.2); setStep({ idx, phase: 'answer' }); return; }
    if (last) { beep(660, 0.3); onFinish(qs.length); return; }
    beep(700, 0.12);
    setStep({ idx: idx + 1, phase: 'read' });
  }, [phase, idx, last, beep, onFinish, qs.length]);
  const left = useCountdown(total, !paused, advance, `${idx}-${phase}`);
  useEffect(() => { onActive(!paused); }, [paused, onActive]);
  // Record only while answering.
  useEffect(() => { rec?.setSlot(phase === 'answer' ? { key: `q${idx}`, label: qs[idx] } : null); }, [idx, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { rec?.setPaused(paused); }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => rec?.setSlot(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const h = e => {
      if (e.target.closest('input, textarea')) return;
      if (e.code === 'Space') { e.preventDefault(); setPaused(p => !p); }
      if (e.code === 'ArrowRight') advance();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [advance]);

  return (
    <div className="card sp-stage">
      <div className="sp-stage-top">
        <span className="badge accent">Part {topic.part}</span>
        <span className="sp-topic">{topic.title}</span>
        {focusBtn}
        <button type="button" className="cadm-mini" onClick={onExit} aria-label="Stop practice" title="Stop"><X size={15} /></button>
      </div>
      <div className="sp-progress">
        {qs.map((_, i) => <span key={i} className={i < idx ? 'done' : i === idx ? 'cur' : ''} />)}
      </div>
      <div className="sp-center">
        <div className="sp-qnum">Question {idx + 1} of {qs.length}</div>
        <div className="sp-question" key={idx}>{qs[idx]}</div>
        <Ring left={left} total={total} tone={phase === 'read' ? 'prep' : ''}
          label={paused ? 'Paused' : phase === 'read' ? 'Read' : 'Answer'} />
        <div className={`sp-phase ${phase}`}>{phase === 'read' ? 'Read the question — your answer time starts next' : 'Speak now'}</div>
      </div>
      <div className="sp-controls">
        <button className="btn secondary" onClick={() => setPaused(p => !p)}>{paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}</button>
        <button className="btn" onClick={advance}>
          {phase === 'read' ? <><Play size={15} /> Start answering</> : last ? <><Check size={15} /> Finish</> : <><SkipForward size={15} /> Next question</>}
        </button>
      </div>
      <div className="sp-keys">Space — pause · → — {phase === 'read' ? 'start answering' : 'next question'}</div>
    </div>
  );
}

// ---------- step 3b: Part 2 runner ----------
function CueCardRunner({ topic, beep, onFinish, onExit, onActive, focusBtn, rec }) {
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
    rec?.setSlot(phase === 'talk' ? { key: 'talk', label: topic.title } : phase === 'followup' ? { key: 'followup', label: topic.questions.join(' ') } : null);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { rec?.setPaused(paused); }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => rec?.setSlot(null), []); // eslint-disable-line react-hooks/exhaustive-deps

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
        {focusBtn}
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
  const [prefs, setPrefs] = useState(() => {
    try { return { focus: localStorage.getItem('sp-focus') !== '0', pomodoro: localStorage.getItem('sp-pomodoro') !== '0', record: localStorage.getItem('sp-record') === '1' }; }
    catch { return { focus: true, pomodoro: true, record: false }; }
  });
  const setPref = (k, v) => { setPrefs(p => ({ ...p, [k]: v })); try { localStorage.setItem(`sp-${k}`, v ? '1' : '0'); } catch { /* ignore */ } };
  const [focus, setFocus] = useState(false);
  const focusRef = useRef(null);
  const rec = useLocalRecorder();

  // Full screen: the practice fills the window (and the screen where the browser allows it).
  const enterFocus = useCallback(() => {
    setFocus(true);
    const el = document.documentElement;
    try { if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {}); } catch { /* not supported */ }
  }, []);
  const leaveFocus = useCallback(() => {
    setFocus(false);
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const h = () => { if (!document.fullscreenElement) setFocus(false); };
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  useEffect(() => () => { try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ignore */ } }, []);
  useEffect(() => {
    document.body.classList.toggle('sp-focus-on', focus);
    return () => document.body.classList.remove('sp-focus-on');
  }, [focus]);

  // Pomodoro: start a focus block (as Speaking) when practice begins, if it isn't running yet.
  const startPomodoro = useCallback(() => {
    if (!timer || timer.running || timer.mode !== 'focus') return;
    if (timer.skill !== 'speaking') timer.setSkill('speaking');
    timer.start();
  }, [timer]);

  // How long this practice session has been going (paused time excluded).
  const sessionMs = useRef(0);
  const sessionSince = useRef(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (stage !== 'run' && stage !== 'done') return undefined;
    const id = setInterval(() => tick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, [stage]);

  // Practice time counts toward the study report (as Speaking) unless a Pomodoro block is already counting it.
  const activeMs = useRef(0);
  const activeSince = useRef(null);
  const setActive = useCallback(on => {
    if (on && activeSince.current == null) activeSince.current = Date.now();
    if (!on && activeSince.current != null) { activeMs.current += Date.now() - activeSince.current; activeSince.current = null; }
    if (on && sessionSince.current == null) sessionSince.current = Date.now();
    if (!on && sessionSince.current != null) { sessionMs.current += Date.now() - sessionSince.current; sessionSince.current = null; }
  }, []);
  const sessionNow = () => sessionMs.current + (sessionSince.current ? Date.now() - sessionSince.current : 0);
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
    rec.clear();
    if (prefs.record) await rec.ensure(); else rec.release();
    try {
      const t = await api.randomSpeakingTopic(part, readSeen(part));
      addSeen(part, t.id);
      setTopic(t); setRunKey(k => k + 1); setStage('run'); setResult(null);
      if (prefs.pomodoro) startPomodoro();
      if (prefs.focus && !focus) enterFocus();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function repeat() { rec.clear(); setRunKey(k => k + 1); setStage('run'); setResult(null); if (prefs.pomodoro) startPomodoro(); }
  const finish = useCallback(n => { flushTime(); setResult({ answered: n }); setStage('done'); }, [flushTime]);
  function exit() { flushTime(); leaveFocus(); rec.clear(); rec.release(); sessionMs.current = 0; sessionSince.current = null; setStage('settings'); }

  return (
    <div className="sp">
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
      {rec.error && prefs.record && <div className="field-hint" style={{ marginBottom: 10, color: 'var(--warn)' }}>{rec.error}</div>}
      {stage === 'choose' && <PartChooser counts={counts} onPick={pick} />}
      {stage === 'settings' && (
        <Settings part={part} seconds={seconds} setSeconds={setSeconds} sound={sound} setSound={setSound} prefs={prefs} setPref={setPref}
          onStart={newTopic} onBack={() => setStage('choose')} busy={busy} />
      )}
      {(stage === 'run' || stage === 'done') && topic && (
        <div className={focus ? 'sp-focus' : 'sp-inline'} ref={focusRef}>
          {focus && (
            <div className="sp-focus-bar">
              <span className="sp-focus-brand"><Hourglass size={15} /> Speaking practice</span>
              {rec.live && <span className="sp-rec-live"><i /> REC</span>}
              <span className="sp-focus-chip" title="Time spent practising this session">
                Practising <b>{fmtClock(sessionNow())}</b>
              </span>
              {timer && (timer.running || timer.remainingMs < timer.durationMs) && (
                <span className={`sp-focus-chip pomo${timer.running ? '' : ' paused'}`} title="Pomodoro timer">
                  <Timer size={13} /> {timer.mode === 'focus' ? 'Pomodoro' : 'Break'} <b>{fmtClock(timer.remainingMs)}</b>
                  <button type="button" onClick={() => (timer.running ? timer.pause() : timer.start())} aria-label={timer.running ? 'Pause Pomodoro' : 'Resume Pomodoro'}>
                    {timer.running ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                </span>
              )}
              <button type="button" className="sp-focus-exit" onClick={leaveFocus}><Minimize2 size={15} /><span className="sp-exit-text">Exit full screen</span></button>
            </div>
          )}
          {!focus && stage === 'run' && (
            <div className="sp-session-line">
              {rec.live && <span className="sp-rec-live"><i /> REC</span>}
              <span>Practising <b>{fmtClock(sessionNow())}</b></span>
              {timer?.running && <span><Timer size={12} /> Pomodoro <b>{fmtClock(timer.remainingMs)}</b></span>}
            </div>
          )}
          <div className="sp-focus-body">
            {stage === 'run' && (topic.part === 2
              ? <CueCardRunner key={runKey} rec={prefs.record ? rec : null} topic={topic} beep={beep} onFinish={finish} onExit={exit} onActive={setActive} focusBtn={!focus && <button type="button" className="cadm-mini" onClick={enterFocus} title="Full screen" aria-label="Full screen"><Maximize2 size={14} /></button>} />
              : <QuestionRunner key={runKey} rec={prefs.record ? rec : null} topic={topic} seconds={seconds} beep={beep} onFinish={finish} onExit={exit} onActive={setActive} focusBtn={!focus && <button type="button" className="cadm-mini" onClick={enterFocus} title="Full screen" aria-label="Full screen"><Maximize2 size={14} /></button>} />)}
            {stage === 'done' && (
              <div className="card sp-stage sp-done">
                <div className="sp-done-icon"><Check size={28} strokeWidth={2.6} /></div>
                <h3 style={{ margin: '0 0 4px' }}>Well done!</h3>
                <div className="card-sub" style={{ margin: 0 }}>Part {topic.part} · {topic.title}</div>
                {topic.part !== 2 && <div className="card-sub" style={{ margin: '4px 0 0' }}>{result?.answered} questions · {seconds} seconds each</div>}
                <div className="card-sub" style={{ margin: '4px 0 0' }}>You've practised for {fmtClock(sessionNow())} this session.</div>
                <Recordings rec={rec} />
                <div className="sp-controls" style={{ marginTop: 18 }}>
                  <button className="btn secondary" onClick={repeat}><RotateCcw size={15} /> Same topic again</button>
                  <button className="btn" onClick={newTopic} disabled={busy}><Shuffle size={15} /> Next random topic</button>
                </div>
                <button type="button" className="back-link" style={{ marginTop: 14 }} onClick={() => { leaveFocus(); rec.clear(); rec.release(); sessionMs.current = 0; sessionSince.current = null; setStage('choose'); }}><Timer size={13} /> Change part or timer</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
