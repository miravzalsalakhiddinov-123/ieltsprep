import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AudioLines, Headphones, Mic, Play, Download, Send, Loader2, X, CheckCircle2, Clock, Maximize2, ArrowLeft, AlertTriangle, RotateCcw
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { toMp3 } from '../utils/mp3';

const P1_ANSWER = 20;      // seconds after each Part 1 question
const P2_PREP = 60;
const P2_SPEAK = 120;
const P2_MIN = 60;         // "I've finished" becomes available after this
const P3_MIN = 30;
const P3_MAX = 60;

const clock = s => { const t = Math.max(0, Math.ceil(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const tgUrl = to => {
  const t = String(to || '').trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith('@')) return `https://t.me/${t.slice(1)}`;
  return `https://${t.replace(/^\/+/, '')}`;
};

// ---------------- list (inside Speaking → Test simulation) ----------------
export function SimulationList() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.speakingSims().then(setData).catch(e => setError(e.message)); }, []);
  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="test-item-skeleton" style={{ height: 160 }} />;
  if (!data.sets.length) {
    return (
      <div className="card empty-state">
        <div className="empty-state-icon"><AudioLines size={22} /></div>
        <div className="empty-state-title">No speaking tests yet</div>
        <div className="empty-state-sub">Your teacher is recording them — check back soon.</div>
      </div>
    );
  }
  return (
    <div className="sim-list">
      {data.sets.map((s, i) => (
        <Link key={s.id} to={`/speaking-sim/${s.id}`} className="sim-card">
          <span className="sim-card-num">{i + 1}</span>
          <span className="sim-card-main">
            <strong>{s.title}</strong>
            <small>Part 1 · {s.p1} questions · Part 2 · Part 3 · {s.p3} questions · about 11–14 min</small>
            {s.times > 0 && <small className="sim-card-done"><CheckCircle2 size={12} /> Done {s.times > 1 ? `${s.times} times` : 'once'}</small>}
          </span>
          <span className="btn sm"><Play size={13} fill="currentColor" /> {s.times ? 'Take again' : 'Start'}</span>
        </Link>
      ))}
    </div>
  );
}

// ---------------- the test ----------------
function buildScript(set, clips) {
  const steps = [];
  const clip = (name, part, extra = {}) => { if (clips?.[name]) steps.push({ kind: 'listen', key: clips[name], part, ...extra }); };
  clip('welcome', 1);
  clip('part1_intro', 1);
  let n = 0;
  const total1 = set.part1.reduce((a, t) => a + t.questions.length, 0);
  set.part1.forEach(t => t.questions.forEach(q => {
    n += 1;
    steps.push({ kind: 'question', part: 1, key: q.audio_key, n, of: total1, answer: P1_ANSWER, min: P1_ANSWER });
  }));
  clip('part2_intro', 2);
  steps.push({ kind: 'cue', part: 2, key: set.part2.audio_key });
  steps.push({ kind: 'prep', part: 2, seconds: P2_PREP });
  clip('part2_start', 2, { afterCue: true });
  steps.push({ kind: 'speak', part: 2, seconds: P2_SPEAK, min: P2_MIN });
  clip('part2_end', 2);
  clip('part3_intro', 3);
  set.part3.forEach((q, i) => steps.push({ kind: 'question', part: 3, key: q.audio_key, n: i + 1, of: set.part3.length, answer: P3_MAX, min: P3_MIN }));
  clip('end', 3);
  return steps;
}

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

export default function SpeakingSimulation() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [set, setSet] = useState(null);
  const [stage, setStage] = useState('loading');   // loading | intro | running | encoding | done | error
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(0);
  const [toLoad, setToLoad] = useState(1);
  const [micOk, setMicOk] = useState(false);
  const [micError, setMicError] = useState('');
  const [step, setStep] = useState(null);           // current step + { remaining, canNext }
  const [elapsed, setElapsed] = useState(0);
  const [notes, setNotes] = useState('');
  const [encodePct, setEncodePct] = useState(0);
  const [result, setResult] = useState(null);       // { url, blob, name, size, seconds, mp3 }
  const [isFull, setIsFull] = useState(false);

  const ctxRef = useRef(null);
  const buffers = useRef({});
  const micStream = useRef(null);
  const micSrc = useRef(null);
  const mixDest = useRef(null);
  const analyser = useRef(null);
  const recorder = useRef(null);
  const chunks = useRef([]);
  const meterEl = useRef(null);
  const nextResolve = useRef(null);
  const cancelled = useRef(false);
  const playing = useRef(null);
  const startedAt = useRef(0);

  // ---------- load set + examiner clips ----------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const s = await api.speakingSim(id);
        if (!alive) return;
        setSet(s);
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || pickMime() === null) throw new Error('This browser can’t record audio. Please use Chrome, Edge or Safari on a computer or phone.');
        const ctx = new AC();
        ctxRef.current = ctx;
        const keys = [...new Set(buildScript(s, s.clips).map(x => x.key).filter(Boolean))];
        setToLoad(keys.length || 1);
        let done = 0;
        await Promise.all(keys.map(async k => {
          const r = await fetch(api.speakingSimAudioUrl(k), { credentials: 'same-origin' });
          if (!r.ok) throw new Error('A question recording could not be loaded. Please tell your teacher.');
          const buf = await r.arrayBuffer();
          buffers.current[k] = await new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej));
          done += 1;
          if (alive) setLoaded(done);
        }));
        if (alive) setStage('intro');
      } catch (e) {
        if (alive) { setError(e.message || 'Could not open this test.'); setStage('error'); }
      }
    })();
    return () => { alive = false; };
  }, [id]);

  // ---------- clean-up ----------
  const stopAll = useCallback(() => {
    cancelled.current = true;
    try { playing.current?.stop(); } catch { /* ignore */ }
    try { if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop(); } catch { /* ignore */ }
    micStream.current?.getTracks().forEach(t => t.stop());
    nextResolve.current?.();
  }, []);
  useEffect(() => () => {
    stopAll();
    try { ctxRef.current?.close(); } catch { /* ignore */ }
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* ignore */ }
  }, [stopAll]);
  useEffect(() => {
    const h = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  useEffect(() => {
    if (stage !== 'running') return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [stage]);

  // ---------- microphone + level meter ----------
  async function enableMic() {
    setMicError('');
    try {
      const ctx = ctxRef.current;
      await ctx.resume();
      if (!micStream.current) {
        micStream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        micSrc.current = ctx.createMediaStreamSource(micStream.current);
        analyser.current = ctx.createAnalyser();
        analyser.current.fftSize = 512;
        micSrc.current.connect(analyser.current);
        mixDest.current = ctx.createMediaStreamDestination();
        micSrc.current.connect(mixDest.current);
      }
      setMicOk(true);
    } catch {
      setMicError('Microphone access was blocked. Allow the microphone in your browser (the icon next to the address bar) and try again.');
    }
  }
  useEffect(() => {
    if (!micOk) return;
    let raf;
    const data = new Uint8Array(256);
    const tick = () => {
      if (analyser.current && meterEl.current) {
        analyser.current.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128));
        meterEl.current.style.setProperty('--lvl', Math.min(1, peak / 60).toFixed(3));
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [micOk, stage]);

  // ---------- engine ----------
  function play(key) {
    const buf = buffers.current[key];
    if (!buf || cancelled.current) return Promise.resolve();
    const ctx = ctxRef.current;
    return new Promise(resolve => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);       // you hear the examiner…
      src.connect(mixDest.current);       // …and so does the recording
      src.onended = () => { playing.current = null; resolve(); };
      playing.current = src;
      src.start();
    });
  }
  function countdown(base, seconds, min) {
    return new Promise(resolve => {
      const t0 = performance.now();
      let canNext = false;
      const finish = () => { clearInterval(iv); nextResolve.current = null; resolve(); };
      const iv = setInterval(() => {
        if (cancelled.current) return finish();
        const gone = (performance.now() - t0) / 1000;
        const remaining = seconds - gone;
        if (min != null && min < seconds && gone >= min && !canNext) canNext = true;
        setStep({ ...base, remaining, total: seconds, canNext, waitNext: min != null && min < seconds ? Math.max(0, min - gone) : null });
        if (remaining <= 0) finish();
      }, 200);
      nextResolve.current = () => { if (canNext || cancelled.current) finish(); };
      setStep({ ...base, remaining: seconds, total: seconds, canNext: false, waitNext: min != null && min < seconds ? min : null });
    });
  }

  async function start() {
    if (!micOk) return;
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* not supported */ }
    cancelled.current = false;
    const ctx = ctxRef.current;
    await ctx.resume();
    const mime = pickMime();
    const rec = new MediaRecorder(mixDest.current.stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
    chunks.current = [];
    rec.ondataavailable = e => { if (e.data?.size) chunks.current.push(e.data); };
    recorder.current = rec;
    rec.start(1000);
    startedAt.current = Date.now();
    setStage('running');
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 500);

    const steps = buildScript(set, set.clips);
    for (const s of steps) {
      if (cancelled.current) break;
      if (s.kind === 'listen') {
        setStep({ ...s });
        await play(s.key);
      } else if (s.kind === 'question') {
        setStep({ ...s, phase: 'listen' });
        await play(s.key);
        if (cancelled.current) break;
        await countdown({ ...s, phase: 'answer' }, s.answer, s.min);
      } else if (s.kind === 'cue') {
        setStep({ ...s });
        await play(s.key);
      } else if (s.kind === 'prep') {
        try { rec.pause(); } catch { /* ignore */ }
        await countdown({ ...s }, s.seconds, null);
        try { rec.resume(); } catch { /* ignore */ }
      } else if (s.kind === 'speak') {
        await countdown({ ...s }, s.seconds, s.min);
      }
    }
    clearInterval(timer);
    if (cancelled.current) return;
    finish();
  }

  async function finish() {
    setStep(null);
    setStage('encoding');
    const rec = recorder.current;
    const blob = await new Promise(resolve => {
      rec.onstop = () => resolve(new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' }));
      try { rec.stop(); } catch { resolve(new Blob(chunks.current, { type: 'audio/webm' })); }
    });
    micStream.current?.getTracks().forEach(t => t.stop());
    const secs = Math.round((Date.now() - startedAt.current) / 1000);
    api.speakingSimFinished(set.id, secs).catch(() => {});
    if (secs >= 60) api.logStudySession?.({ skill: 'speaking', seconds: Math.min(secs, 7200), ended_at: new Date().toISOString() }).catch?.(() => {});
    const who = (user?.name || 'Student').replace(/[\\/:*?"<>|]+/g, '').trim();
    const base = `IELTS Speaking - ${set.title} - ${who} - ${new Date().toISOString().slice(0, 10)}`.replace(/[\\/:*?"<>|]+/g, '');
    try {
      const out = await toMp3(blob, setEncodePct);
      setResult({ url: URL.createObjectURL(out.blob), name: `${base}.mp3`, size: out.blob.size, seconds: Math.round(out.seconds), mp3: true });
    } catch {
      const ext = (blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm');
      setResult({ url: URL.createObjectURL(blob), name: `${base}.${ext}`, size: blob.size, seconds: secs, mp3: false });
    }
    setStage('done');
  }

  function quit() {
    if (stage === 'running' && !window.confirm('Leave the test? Your recording will be lost.')) return;
    stopAll();
    navigate('/speaking-writing?tab=speaking&view=simulation');
  }
  function toggleFull() {
    try {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    } catch { /* ignore */ }
  }

  // ---------- screens ----------
  if (stage === 'error') {
    return (
      <div className="sim-page sim-center">
        <AlertTriangle size={30} />
        <p>{error}</p>
        <Link className="btn secondary" to="/speaking-writing?tab=speaking&view=simulation">Back</Link>
      </div>
    );
  }
  if (stage === 'loading' || !set) {
    return (
      <div className="sim-page sim-center">
        <Loader2 className="spin" size={26} />
        <p>Loading the examiner’s questions… {toLoad > 1 ? `${loaded}/${toLoad}` : ''}</p>
      </div>
    );
  }

  const sendUrl = tgUrl(set.send_to);
  const part = step?.part || (stage === 'done' || stage === 'encoding' ? 3 : 1);

  return (
    <div className={`sim-page stage-${stage}`}>
      <header className="sim-top">
        <div className="sim-brand"><AudioLines size={17} /> IELTS Speaking</div>
        {stage === 'running' && (
          <div className="sim-parts">
            {[1, 2, 3].map(p => <span key={p} className={p === part ? 'on' : p < part ? 'past' : ''}>Part {p}</span>)}
          </div>
        )}
        <div className="sim-top-right">
          {stage === 'running' && <span className="sim-rec"><i /> REC {clock(elapsed)}</span>}
          {document.fullscreenEnabled && (
            <button className="sim-icon" onClick={toggleFull} title={isFull ? 'Exit full screen' : 'Full screen'}><Maximize2 size={16} /></button>
          )}
          {stage !== 'encoding' && <button className="sim-icon" onClick={quit} title="Leave"><X size={17} /></button>}
        </div>
      </header>

      {stage === 'intro' && (
        <main className="sim-intro">
          <div className="sim-intro-text">
            <h1>{set.title}</h1>
            <div className="sim-instructions">{set.instructions}</div>
          </div>
          <aside className="sim-intro-side">
            <div className="sim-check">
              <h3><Mic size={16} /> Microphone</h3>
              {!micOk ? (
                <>
                  <p>Allow the microphone, then say something to check that your voice is picked up.</p>
                  <button className="btn" onClick={enableMic}><Mic size={15} /> Allow microphone</button>
                  {micError && <div className="error-text" style={{ marginTop: 10 }}>{micError}</div>}
                </>
              ) : (
                <>
                  <p>Say a few words — the bar should move.</p>
                  <div className="sim-meter" ref={meterEl}><span /></div>
                </>
              )}
            </div>
            <div className="sim-check">
              <h3><Headphones size={16} /> Before you begin</h3>
              <ul>
                <li>Quiet room, headphones if possible.</li>
                <li>The questions are spoken only.</li>
                <li>You can’t pause or go back.</li>
                <li>It takes about 11–14 minutes.</li>
              </ul>
            </div>
            <button className="btn sim-start" disabled={!micOk} onClick={start}><Play size={16} fill="currentColor" /> Start the test</button>
          </aside>
        </main>
      )}

      {stage === 'running' && step && <RunningView step={step} cue={set.part2.cue} notes={notes} setNotes={setNotes} meterRef={meterEl} onNext={() => nextResolve.current?.()} />}

      {stage === 'encoding' && (
        <main className="sim-center">
          <CheckCircle2 size={40} className="sim-ok" />
          <h2>That is the end of the speaking test.</h2>
          <p>Preparing your recording… {Math.round(encodePct * 100)}%</p>
          <div className="sim-progress"><span style={{ width: `${Math.round(encodePct * 100)}%` }} /></div>
        </main>
      )}

      {stage === 'done' && result && (
        <main className="sim-center sim-done">
          <CheckCircle2 size={44} className="sim-ok" />
          <h2>Well done — you finished the test!</h2>
          <p className="sim-done-sub">Your whole performance ({clock(result.seconds)}) is ready.</p>
          <audio controls src={result.url} className="sim-audio" />
          <a className="btn sim-download" href={result.url} download={result.name}>
            <Download size={17} /> Download recording ({(result.size / 1048576).toFixed(1)} MB{result.mp3 ? ', MP3' : ''})
          </a>
          <div className="sim-send">
            <Send size={18} />
            <div>
              <strong>Now send the file to your teacher</strong>
              <span>Send the downloaded recording on Telegram to <b>{set.send_to}</b></span>
            </div>
            {sendUrl && <a className="btn secondary" href={sendUrl} target="_blank" rel="noreferrer">Open Telegram</a>}
          </div>
          <p className="sim-warn">The recording is only on this device — it isn’t saved anywhere else. Download it before you leave this page.</p>
          <div className="sim-done-actions">
            <Link className="btn secondary" to="/speaking-writing?tab=speaking&view=simulation"><ArrowLeft size={15} /> Back to Speaking</Link>
            <button className="btn secondary" onClick={() => window.location.reload()}><RotateCcw size={15} /> Take it again</button>
          </div>
        </main>
      )}
    </div>
  );
}

function RunningView({ step, cue, notes, setNotes, meterRef, onNext }) {
  const answering = step.phase === 'answer' || step.kind === 'speak';
  const pct = step.total ? Math.max(0, Math.min(1, step.remaining / step.total)) : 0;

  if (step.kind === 'cue' || step.kind === 'prep' || step.kind === 'speak' || step.afterCue) {
    return (
      <main className="sim-p2">
        <div className="sim-cue">
          <div className="sim-cue-label">Part 2 · Task card</div>
          <div className="sim-cue-text">{cue}</div>
        </div>
        <div className="sim-p2-side">
          {(step.kind === 'cue' || step.afterCue) && <Status icon={<Headphones size={30} />} title="Listen to the examiner" sub="Read the task card." />}
          {step.kind === 'prep' && (
            <>
              <Timer pct={pct} remaining={step.remaining} label="Preparation" />
              <p className="sim-hint">You have one minute to prepare. You can make notes — they are not recorded or saved.</p>
              <textarea className="sim-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes…" />
            </>
          )}
          {step.kind === 'speak' && (
            <>
              <Timer pct={pct} remaining={step.remaining} label="Speak now" live meterRef={meterRef} />
              <p className="sim-hint">Talk about the topic until the time ends.</p>
              <button className="btn secondary sim-next" disabled={!step.canNext} onClick={onNext}>
                {step.canNext ? 'I’ve finished' : `I’ve finished (available in ${clock(step.waitNext)})`}
              </button>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="sim-center sim-run">
      {step.kind === 'question' && <div className="sim-qcount">Part {step.part} · Question {step.n} of {step.of}</div>}
      {!answering ? (
        <Status icon={<Headphones size={34} />} title="Listen to the examiner" sub={step.kind === 'question' ? 'The question is spoken only.' : ''} />
      ) : (
        <>
          <Timer pct={pct} remaining={step.remaining} label="Your answer" live meterRef={meterRef} />
          {step.part === 3 && (
            <button className="btn secondary sim-next" disabled={!step.canNext} onClick={onNext}>
              {step.canNext ? 'Next question' : `Next question (available in ${clock(step.waitNext)})`}
            </button>
          )}
          {step.part === 1 && <p className="sim-hint">The next question starts automatically.</p>}
        </>
      )}
    </main>
  );
}

function Status({ icon, title, sub }) {
  return (
    <div className="sim-status">
      <div className="sim-pulse">{icon}</div>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  );
}

function Timer({ pct, remaining, label, live, meterRef }) {
  const R = 70, C = 2 * Math.PI * R;
  return (
    <div className={`sim-timer${live ? ' live' : ''}`} ref={live ? meterRef : null}>
      <svg viewBox="0 0 160 160">
        <circle cx="80" cy="80" r={R} className="bg" />
        <circle cx="80" cy="80" r={R} className="fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - pct) }} />
      </svg>
      <div className="sim-timer-in">
        {live ? <Mic size={18} /> : <Clock size={18} />}
        <strong>{clock(remaining)}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
