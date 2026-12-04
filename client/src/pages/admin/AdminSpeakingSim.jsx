import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AudioLines, Plus, Pencil, Trash2, ArrowLeft, Mic, Square, Upload, Check, RotateCcw, X, Loader2, Settings2, CheckCircle2, Circle } from 'lucide-react';
import { api } from '../../api/client';

// /admin/speaking-sim        → sets + shared instructions & examiner lines
// /admin/speaking-sim/:id    → one set: Part 1 topics, Part 2 card, Part 3
export default function AdminSpeakingSim() {
  const { id } = useParams();
  return id ? <SetEditor id={id} /> : <SetList />;
}

const CLIPS = [
  ['welcome', 'Welcome (start of the test)', 'Hello. This is the IELTS Speaking test. The test has three parts. Let’s begin.'],
  ['part1_intro', 'Part 1 — introduction', 'In this first part, I’d like to ask you some questions about yourself.'],
  ['part2_intro', 'Part 2 — instructions', 'Now I’m going to give you a topic, and I’d like you to talk about it for one to two minutes. Before you talk, you’ll have one minute to think about what you’re going to say. You can make some notes if you wish. Here is your topic.'],
  ['part2_start', 'Part 2 — start speaking (after the minute)', 'All right? Remember, you have one to two minutes for this, so don’t worry if I stop you. I’ll tell you when the time is up. Can you start speaking now, please?'],
  ['part2_end', 'Part 2 — end', 'Thank you.'],
  ['part3_intro', 'Part 3 — introduction', 'We’ve been talking about this topic, and now I’d like to discuss with you some more general questions related to it.'],
  ['end', 'End of the test', 'Thank you. That is the end of the speaking test.']
];

// ---------------- clip recorder ----------------
export function ClipRecorder({ value, onChange, label = 'Record' }) {
  const [state, setState] = useState('idle'); // idle | recording | preview | uploading
  const [secs, setSecs] = useState(0);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const rec = useRef(null);
  const timer = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => () => { clearInterval(timer.current); rec.current?.stream?.getTracks().forEach(t => t.stop()); }, []);

  async function startRec() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported?.(m)) || '';
      const m = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : {});
      const chunks = [];
      m.ondataavailable = e => e.data?.size && chunks.push(e.data);
      m.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: m.mimeType || 'audio/webm' });
        setPreview({ blob, url: URL.createObjectURL(blob) });
        setState('preview');
      };
      rec.current = m;
      m.start();
      setSecs(0);
      const t0 = Date.now();
      timer.current = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 250);
      setState('recording');
    } catch {
      setError('Microphone blocked — allow it in the browser.');
    }
  }
  function stopRec() { clearInterval(timer.current); try { rec.current?.stop(); } catch { /* ignore */ } }
  async function upload(blob, name) {
    setState('uploading'); setError('');
    try {
      const { key } = await api.adminUploadSimAudio(blob, name);
      onChange(key);
      setPreview(null);
      setState('idle');
    } catch (e) { setError(e.message); setState(preview ? 'preview' : 'idle'); }
  }
  function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) { setError('That file is over 4 MB.'); return; }
    upload(f, f.name);
  }

  return (
    <div className="ssa-clip">
      {state === 'recording' && (
        <>
          <span className="ssa-recdot" /> <span className="ssa-secs">{secs}s</span>
          <button type="button" className="btn sm danger-btn" onClick={stopRec}><Square size={12} fill="currentColor" /> Stop</button>
        </>
      )}
      {state === 'preview' && preview && (
        <>
          <audio controls src={preview.url} />
          <button type="button" className="btn sm" onClick={() => upload(preview.blob, preview.blob.type.includes('mp4') ? 'clip.m4a' : 'clip.webm')}><Check size={13} /> Use</button>
          <button type="button" className="cadm-mini" onClick={startRec} title="Record again"><RotateCcw size={13} /></button>
          <button type="button" className="cadm-mini" onClick={() => { setPreview(null); setState('idle'); }} title="Cancel"><X size={13} /></button>
        </>
      )}
      {state === 'uploading' && <span className="ssa-secs"><Loader2 className="spin" size={14} /> Saving…</span>}
      {state === 'idle' && (
        <>
          {value ? <audio controls preload="none" src={api.speakingSimAudioUrl(value)} /> : null}
          <button type="button" className={`btn sm ${value ? 'secondary' : ''}`} onClick={startRec}><Mic size={13} /> {value ? 'Re-record' : label}</button>
          <button type="button" className="cadm-mini" onClick={() => fileRef.current?.click()} title="Upload an audio file"><Upload size={13} /></button>
          {value && <button type="button" className="cadm-mini danger" onClick={() => onChange(null)} title="Remove the recording"><Trash2 size={13} /></button>}
          <input ref={fileRef} type="file" accept="audio/*" hidden onChange={pickFile} />
        </>
      )}
      {error && <span className="ssa-err">{error}</span>}
    </div>
  );
}

// ---------------- list + shared settings ----------------
function SetList() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const load = useCallback(() => { api.adminSpeakingSims().then(setData).catch(e => setError(e.message)); }, []);
  useEffect(load, [load]);

  async function create() {
    const n = (data?.sets.length || 0) + 1;
    const { id } = await api.adminCreateSpeakingSim({
      title: `Speaking Test ${n}`,
      part1: [{ topic: '', questions: blankQs(4) }, { topic: '', questions: blankQs(3) }, { topic: '', questions: blankQs(3) }],
      part2: { cue: '' },
      part3: blankQs(3)
    });
    navigate(`/admin/speaking-sim/${id}`);
  }
  async function toggle(s) {
    setError('');
    try { await api.adminUpdateSpeakingSim(s.id, { published: !s.published }); load(); } catch (e) { setError(e.message); }
  }
  async function remove(s) {
    if (!window.confirm(`Delete “${s.title}” and all its recordings?`)) return;
    await api.adminDeleteSpeakingSim(s.id); load();
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Speaking Simulation</div>
          <div className="section-head-sub">Full Speaking tests asked in your voice. Students see them in Speaking → Test simulation, answer on a timer, and download their recording to send to you.</div>
        </div>
        <div className="row-actions">
          <button className="btn secondary" onClick={() => setShowSettings(s => !s)}><Settings2 size={15} /> Instructions &amp; examiner lines</button>
          <button className="btn" onClick={create}><Plus size={15} strokeWidth={2.4} /> New set</button>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {data && showSettings && <SharedSettings initial={data.settings} onSaved={load} />}
      {!data ? <div className="test-item-skeleton" style={{ height: 200 }} /> : !data.sets.length ? (
        <div className="card empty-state">
          <div className="empty-state-icon"><AudioLines size={22} /></div>
          <div className="empty-state-title">No sets yet</div>
          <div className="empty-state-sub">Click “New set”, then record your questions: Part 1 (10 questions on 3 topics), the Part 2 card, and 3 Part 3 questions.</div>
        </div>
      ) : (
        <div className="sp-admin-list">
          {data.sets.map(s => (
            <div key={s.id} className={`card compact sp-admin-item${s.published ? '' : ' hidden'}`}>
              <div className="sp-admin-main">
                <div className="sp-admin-title">{s.title}</div>
                <div className="ssa-flags">
                  <span className={s.p1 >= 10 ? 'on' : ''}>Part 1: {s.p1}/10 recorded · {s.p1_topics} topic{s.p1_topics === 1 ? '' : 's'}</span>
                  <span className={s.p2 ? 'on' : ''}>Part 2: {s.p2 ? 'card ready' : 'no card'}</span>
                  <span className={s.p3 >= 3 ? 'on' : ''}>Part 3: {s.p3}/3 recorded</span>
                  <span>{s.finished} finished</span>
                </div>
              </div>
              <div className="row-actions">
                <button className={`cadm-pill ${s.published ? 'on' : 'off'}`} onClick={() => toggle(s)} disabled={!s.ready && !s.published} title={s.ready ? '' : 'Record the questions first'}>{s.published ? 'Visible' : 'Hidden'}</button>
                <Link className="cadm-mini" to={`/admin/speaking-sim/${s.id}`} aria-label="Edit"><Pencil size={13} /></Link>
                <button className="cadm-mini danger" onClick={() => remove(s)} aria-label="Delete"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const blankQs = n => Array.from({ length: n }, () => ({ note: '', audio_key: null }));

function SharedSettings({ initial, onSaved }) {
  const [instructions, setInstructions] = useState(initial.instructions || '');
  const [sendTo, setSendTo] = useState(initial.send_to || '');
  const [clips, setClips] = useState(initial.clips || {});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function save(patch) {
    setError('');
    try {
      const out = await api.adminSaveSimSettings(patch);
      setClips(out.clips);
      setMsg('Saved'); setTimeout(() => setMsg(''), 1800);
      onSaved?.();
    } catch (e) { setError(e.message); }
  }

  return (
    <div className="card ssa-settings">
      <div className="ssa-settings-grid">
        <div>
          <div className="field">
            <label>Instructions to candidates (shown before every test)</label>
            <textarea className="input ssa-instr" rows={18} value={instructions} onChange={e => setInstructions(e.target.value)} />
          </div>
          <div className="field">
            <label>Where students send the recording</label>
            <input className="input" value={sendTo} onChange={e => setSendTo(e.target.value)} placeholder="t.me/yourname" />
          </div>
          <div className="row-actions">
            <button className="btn" onClick={() => save({ instructions, send_to: sendTo })}>Save text</button>
            {msg && <span className="atr-saved">{msg}</span>}
          </div>
          {error && <div className="error-text">{error}</div>}
        </div>
        <div>
          <div className="ssa-sub">Examiner lines — recorded once, used in every set (all optional)</div>
          {CLIPS.map(([k, label, script]) => (
            <div key={k} className="ssa-line">
              <div className="ssa-line-head">{clips[k] ? <CheckCircle2 size={14} className="ok" /> : <Circle size={14} />} <strong>{label}</strong></div>
              <div className="ssa-script">“{script}”</div>
              <ClipRecorder value={clips[k]} onChange={key => save({ clips: { [k]: key } })} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- one set ----------------
function SetEditor({ id }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [save, setSave] = useState('');
  const timer = useRef(null);
  const first = useRef(true);
  const latest = useRef(null);

  useEffect(() => { api.adminSpeakingSim(id).then(x => { setS(x); latest.current = x; }).catch(e => setError(e.message)); }, [id]);

  const persist = useCallback(async () => {
    const x = latest.current;
    if (!x) return;
    setSave('saving');
    try {
      await api.adminUpdateSpeakingSim(id, { title: x.title, part1: x.part1, part2: x.part2, part3: x.part3, published: x.published });
      setSave('saved'); setError('');
    } catch (e) { setSave('error'); setError(e.message); }
  }, [id]);

  function update(fn, now = false) {
    setS(prev => {
      const next = fn(prev);
      latest.current = next;
      return next;
    });
    first.current = false;
    clearTimeout(timer.current);
    timer.current = setTimeout(persist, now ? 50 : 900);
  }
  useEffect(() => () => { clearTimeout(timer.current); if (!first.current) persist(); }, [persist]);

  if (error && !s) return <div className="error-text">{error}</div>;
  if (!s) return <div className="test-item-skeleton" style={{ height: 300 }} />;

  const p1count = s.part1.reduce((a, t) => a + t.questions.filter(q => q.audio_key).length, 0);
  const p1total = s.part1.reduce((a, t) => a + t.questions.length, 0);
  const setTopic = (ti, patch) => update(x => ({ ...x, part1: x.part1.map((t, i) => i === ti ? { ...t, ...patch } : t) }));
  const setQ1 = (ti, qi, patch, now) => update(x => ({ ...x, part1: x.part1.map((t, i) => i !== ti ? t : { ...t, questions: t.questions.map((q, j) => j === qi ? { ...q, ...patch } : q) }) }), now);
  const setQ3 = (qi, patch, now) => update(x => ({ ...x, part3: x.part3.map((q, j) => j === qi ? { ...q, ...patch } : q) }), now);
  let qn = 0;

  return (
    <div className="ssa-editor">
      <Link to="/admin/speaking-sim" className="tr-back icon-text"><ArrowLeft size={15} /> All sets</Link>
      <div className="section-head">
        <div style={{ flex: 1 }}>
          <input className="input ssa-title" value={s.title} onChange={e => update(x => ({ ...x, title: e.target.value }))} />
          <div className="section-head-sub">The question text you type is only a note for you — students hear your recording and never see it (except the Part 2 card). Everything saves automatically.</div>
        </div>
        <div className="row-actions">
          <span className={`ssa-save ${save}`}>{save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' : save === 'error' ? 'Not saved' : ''}</span>
          <label className="pl-toggle"><input type="checkbox" checked={s.published} onChange={e => update(x => ({ ...x, published: e.target.checked }), true)} /> Visible to students</label>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}

      <div className="card ssa-part">
        <div className="ssa-part-head">
          <h3>Part 1 <small>· {p1count}/{p1total} recorded · students get 20 seconds after each question</small></h3>
          <button className="btn secondary sm" onClick={() => update(x => ({ ...x, part1: [...x.part1, { topic: '', questions: blankQs(3) }] }))} disabled={s.part1.length >= 6}><Plus size={13} /> Topic</button>
        </div>
        {p1total !== 10 && <div className="ssa-tip">The real test usually has about 10 questions on three topics.</div>}
        {s.part1.map((t, ti) => (
          <div key={ti} className="ssa-topic">
            <div className="ssa-topic-head">
              <span className="ssa-topic-n">Topic {ti + 1}</span>
              <input className="input" value={t.topic} placeholder="e.g. Hometown (only you see this)" onChange={e => setTopic(ti, { topic: e.target.value })} />
              <button className="cadm-mini danger" onClick={() => update(x => ({ ...x, part1: x.part1.filter((_, i) => i !== ti) }))} title="Remove topic"><Trash2 size={13} /></button>
            </div>
            {t.questions.map((q, qi) => {
              qn += 1;
              return (
                <div className="ssa-q" key={qi}>
                  <span className="atr-qn">{qn}</span>
                  <input className="input" value={q.note} placeholder={qi === 0 ? 'Let’s talk about your hometown. Where is it?' : 'Question (note for you)'} onChange={e => setQ1(ti, qi, { note: e.target.value })} />
                  <ClipRecorder value={q.audio_key} onChange={key => setQ1(ti, qi, { audio_key: key }, true)} />
                  <button className="cadm-mini danger" onClick={() => setTopic(ti, { questions: t.questions.filter((_, j) => j !== qi) })} title="Remove question"><X size={13} /></button>
                </div>
              );
            })}
            <button className="ssa-addq" onClick={() => setTopic(ti, { questions: [...t.questions, { note: '', audio_key: null }] })}><Plus size={12} /> Question</button>
          </div>
        ))}
      </div>

      <div className="card ssa-part">
        <div className="ssa-part-head"><h3>Part 2 <small>· shown on screen · 1 minute to prepare, 2 minutes to speak</small></h3></div>
        <div className="ssa-p2">
          <div className="field" style={{ flex: 1 }}>
            <label>Task card (students see this)</label>
            <textarea className="input ssa-cue" rows={8} value={s.part2.cue || ''} onChange={e => update(x => ({ ...x, part2: { ...x.part2, cue: e.target.value } }))}
              placeholder={'Describe a time when you helped someone.\n\nYou should say:\n• who you helped\n• why they needed help\n• how you helped them\nand explain how you felt about helping this person.'} />
          </div>
          <div className="ssa-p2-side">
            <label className="ssa-label">Your voice reading the topic (optional)</label>
            <div className="ssa-script">“I’d like you to describe a time when you helped someone.”</div>
            <ClipRecorder value={s.part2.audio_key} onChange={key => update(x => ({ ...x, part2: { ...x.part2, audio_key: key } }), true)} />
            {s.part2.cue?.trim() && <div className="sim-cue ssa-cue-preview"><div className="sim-cue-label">Preview</div><div className="sim-cue-text">{s.part2.cue}</div></div>}
          </div>
        </div>
      </div>

      <div className="card ssa-part">
        <div className="ssa-part-head">
          <h3>Part 3 <small>· {s.part3.filter(q => q.audio_key).length}/{s.part3.length} recorded · answers of 30 seconds to 1 minute</small></h3>
          <button className="btn secondary sm" onClick={() => update(x => ({ ...x, part3: [...x.part3, { note: '', audio_key: null }] }))} disabled={s.part3.length >= 8}><Plus size={13} /> Question</button>
        </div>
        {s.part3.map((q, qi) => (
          <div className="ssa-q" key={qi}>
            <span className="atr-qn">{qi + 1}</span>
            <input className="input" value={q.note} placeholder="Question (note for you)" onChange={e => setQ3(qi, { note: e.target.value })} />
            <ClipRecorder value={q.audio_key} onChange={key => setQ3(qi, { audio_key: key }, true)} />
            <button className="cadm-mini danger" onClick={() => update(x => ({ ...x, part3: x.part3.filter((_, j) => j !== qi) }))} title="Remove question"><X size={13} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
