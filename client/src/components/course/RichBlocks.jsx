import { useEffect, useRef, useState } from 'react';
import { Plus, Check, Loader2, Volume2, Mic, Square, Play, RotateCcw, Timer, StickyNote, Layers } from 'lucide-react';
import { api } from '../../api/client';
import { speak, canSpeak } from '../vocab/Flashcards';
import { Inline } from './Blocks';

// ---------- vocabulary list with "add to my flashcards" ----------
export function VocabBlock({ block: b, deckTitle }) {
  const items = b.items || [];
  const [saved, setSaved] = useState(() => new Set());
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState('');
  const deck = deckTitle || 'Saved words';

  useEffect(() => {
    let alive = true;
    api.savedWords(items.map(i => i.en)).then(list => { if (alive) setSaved(new Set(list)); }).catch(() => {});
    return () => { alive = false; };
  }, [b]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(list, key) {
    setBusy(key); setNote('');
    try {
      const r = await api.saveWords(deck, list.map(i => ({ en: i.en, tr: i.tr, example: i.ex || '' })));
      setSaved(s => { const n = new Set(s); list.forEach(i => n.add(i.en.toLowerCase())); return n; });
      setNote(r.added.length ? `Added to your deck “${r.deck.title}”.` : 'Already in your flashcards.');
    } catch (e) { setNote(e.message); }
    setBusy(null);
  }
  const allSaved = items.every(i => saved.has(i.en.toLowerCase()));

  return (
    <div className="cb-vocab">
      <div className="cb-vocab-head">
        <span><Layers size={14} /> {b.title || 'Vocabulary'}</span>
        <button className="btn sm secondary" disabled={allSaved || busy === 'all'} onClick={() => save(items.filter(i => !saved.has(i.en.toLowerCase())), 'all')}>
          {busy === 'all' ? <Loader2 size={13} className="spin" /> : allSaved ? <Check size={13} /> : <Plus size={13} />}
          {allSaved ? 'All in my cards' : 'Add all to my cards'}
        </button>
      </div>
      <div className="cb-vocab-list">
        {items.map((it, i) => {
          const isSaved = saved.has(it.en.toLowerCase());
          return (
            <div className="cb-vocab-row" key={i}>
              <div className="cb-vocab-main">
                <span className="cb-vocab-en">
                  <b>{it.en}</b>
                  {canSpeak && <button className="cb-vocab-say" onClick={() => speak(it.en)} title="Listen"><Volume2 size={12} /></button>}
                </span>
                <span className="cb-vocab-tr">{it.tr}</span>
                {it.ex && <span className="cb-vocab-ex">{it.ex}</span>}
              </div>
              <button className={`cb-vocab-add${isSaved ? ' on' : ''}`} disabled={isSaved || busy === i} onClick={() => save([it], i)} title={isSaved ? 'In your flashcards' : 'Add to my flashcards'}>
                {busy === i ? <Loader2 size={13} className="spin" /> : isSaved ? <Check size={13} /> : <Plus size={13} />}
              </button>
            </div>
          );
        })}
      </div>
      {note && <div className="cb-vocab-note">{note} {note.startsWith('Added') && <a href="/vocabulary">Open my flashcards →</a>}</div>}
    </div>
  );
}

// ---------- model answer split into labelled parts ----------
export function ModelAnswer({ block: b }) {
  return (
    <div className="cb-model">
      {b.title && <div className="cb-model-title">{b.title}</div>}
      {(b.parts || []).map((p, i) => (
        <div className="cb-model-part" key={i}>
          {p.label && <span className="cb-model-label">{p.label}</span>}
          <p><Inline text={p.text} k={`m${i}`} /></p>
        </div>
      ))}
    </div>
  );
}

// ---------- cue card with 1-minute prep, 2-minute talk and a local recording ----------
const fmt = s => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
function beep(freq = 880) {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.18);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.2);
    setTimeout(() => c.close(), 400);
  } catch { /* no audio */ }
}

export function CueCard({ block: b }) {
  const [phase, setPhase] = useState('idle');   // idle | prep | talk | done
  const [left, setLeft] = useState(60);
  const [notes, setNotes] = useState('');
  const [rec, setRec] = useState(false);       // record while talking?
  const [audio, setAudio] = useState(null);
  const [micErr, setMicErr] = useState('');
  const mr = useRef(null); const chunks = useRef([]); const stream = useRef(null);

  useEffect(() => {
    if (phase !== 'prep' && phase !== 'talk') return;
    const t = setInterval(() => setLeft(x => x - 1), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (left > 0) return;
    if (phase === 'prep') startTalk();
    else if (phase === 'talk') stop();
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { try { stream.current?.getTracks().forEach(t => t.stop()); } catch { /* */ } if (audio) URL.revokeObjectURL(audio); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function startTalk() {
    beep(990);
    setPhase('talk'); setLeft(120);
    if (!rec) return;
    try {
      stream.current = stream.current || await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const m = new MediaRecorder(stream.current);
      m.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      m.onstop = () => { const blob = new Blob(chunks.current, { type: m.mimeType || 'audio/webm' }); setAudio(a => { if (a) URL.revokeObjectURL(a); return URL.createObjectURL(blob); }); };
      m.start(); mr.current = m;
    } catch { setMicErr('Could not use the microphone — check the browser permission.'); }
  }
  function stop() {
    beep(660);
    try { if (mr.current && mr.current.state !== 'inactive') mr.current.stop(); } catch { /* */ }
    try { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; } catch { /* */ }
    setPhase('done');
  }
  function start() { setAudio(null); setMicErr(''); setPhase('prep'); setLeft(60); beep(); }
  const total = phase === 'prep' ? 60 : 120;

  return (
    <div className={`cb-cue phase-${phase}`}>
      <div className="cb-cue-card">
        <span className="cb-cue-kicker">Cue card</span>
        <p className="cb-cue-topic">{b.topic}</p>
        {(b.points || []).length > 0 && (
          <ul className="cb-cue-points">
            {b.points.map((p, i) => (/^you should say/i.test(p) ? <li key={i} className="lead">{p}</li> : <li key={i}>{p}</li>))}
          </ul>
        )}
      </div>
      <div className="cb-cue-panel">
        {phase === 'idle' && (
          <>
            <button className="btn sm" onClick={start}><Play size={13} /> Start: 1 min prep + 2 min talk</button>
            <label className="cb-cue-rec"><input type="checkbox" checked={rec} onChange={e => setRec(e.target.checked)} /> <Mic size={13} /> Record my answer <small>(stays on this device)</small></label>
          </>
        )}
        {(phase === 'prep' || phase === 'talk') && (
          <>
            <div className="cb-cue-timer">
              <span className={`cb-cue-phase ${phase}`}>{phase === 'prep' ? <><StickyNote size={13} /> Prepare</> : <>{rec && !micErr ? <span className="cb-cue-dot" /> : <Timer size={13} />} Speak</>}</span>
              <b>{fmt(left)}</b>
              <span className="cb-cue-bar"><span style={{ width: `${((total - left) / total) * 100}%` }} /></span>
              {phase === 'prep'
                ? <button className="btn sm secondary" onClick={startTalk}>Start speaking now</button>
                : <button className="btn sm secondary" onClick={stop}><Square size={12} /> Finish</button>}
            </div>
            {phase === 'prep' && <textarea className="input cb-cue-notes" rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes: letters of the strategy + 2–4 keywords each" />}
            {phase === 'talk' && notes && <div className="cb-cue-notes-view">{notes}</div>}
            {micErr && <small className="error-text">{micErr}</small>}
          </>
        )}
        {phase === 'done' && (
          <div className="cb-cue-done">
            {audio ? <audio controls src={audio} /> : <span>Done! {rec ? '' : 'Tip: tick “Record my answer” next time to listen back.'}</span>}
            <button className="btn sm secondary" onClick={() => setPhase('idle')}><RotateCcw size={13} /> Try again</button>
          </div>
        )}
      </div>
    </div>
  );
}
