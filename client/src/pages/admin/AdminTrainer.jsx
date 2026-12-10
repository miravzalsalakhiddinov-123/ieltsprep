import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BookOpen, Headphones, ArrowLeft, Plus, Pencil, Trash2, Eye, X, PlayCircle, FileText, Upload, Wand2,
  ChevronUp, ChevronDown, Save, Code2, Loader2, Check
} from 'lucide-react';
import { api } from '../../api/client';
import { readTestInfo } from '../../utils/htmlTestInfo';
import { YouTubeEmbed, youtubeId, renderExplanation } from '../Trainer';
import { GROUP_KINDS, DEFAULT_INSTRUCTIONS, numberGroups, buildTaskHtml } from '../../utils/trainerHtml';

// /admin/trainer            → all question types
// /admin/trainer/:typeId    → explanation, video, tasks of one type
export default function AdminTrainer() {
  const { typeId } = useParams();
  return typeId ? <TypeEditor typeId={typeId} /> : <TypeList />;
}

function TypeList() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api.adminTrainerTypes().then(setRows).catch(e => setError(e.message)); }, []);
  useEffect(load, [load]);
  async function toggle(t) { await api.adminUpdateTrainerType(t.id, { published: !t.published }); load(); }

  const groups = [['reading', 'Reading', BookOpen], ['listening', 'Listening', Headphones]];
  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Listening &amp; Reading Trainer</div>
          <div className="section-head-sub">One page per question type: a written explanation (and optionally a YouTube video), then practice tasks. Types stay “Soon” for students until you make them visible.</div>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {!rows && <div className="test-item-skeleton" style={{ height: 240 }} />}
      {rows && groups.map(([skill, label, Icon]) => (
        <div key={skill} className="atr-group">
          <div className="atr-group-title icon-text"><Icon size={16} /> {label}</div>
          <div className="sp-admin-list">
            {rows.filter(r => r.skill === skill).map((t, i) => (
              <div key={t.id} className={`card compact sp-admin-item${t.published ? '' : ' hidden'}`}>
                <div className="sp-admin-main">
                  <div className="sp-admin-title"><span className="atr-num">{i + 1}</span>{t.qtype}</div>
                  <div className="atr-flags">
                    <span className={t.has_text ? 'on' : ''}><FileText size={12} /> {t.has_text ? 'Explanation' : 'No explanation'}</span>
                    <span className={t.has_video ? 'on' : ''}><PlayCircle size={12} /> {t.has_video ? 'Video' : 'No video'}</span>
                    <span className={t.task_count ? 'on' : ''}>{t.task_count} task{t.task_count === 1 ? '' : 's'}</span>
                  </div>
                </div>
                <div className="row-actions">
                  <button className={`cadm-pill ${t.published ? 'on' : 'off'}`} onClick={() => toggle(t)}>{t.published ? 'Visible' : 'Soon'}</button>
                  <Link className="btn secondary sm" to={`/admin/trainer/${t.id}`}><Pencil size={13} /> Edit</Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TypeEditor({ typeId }) {
  const navigate = useNavigate();
  const [t, setT] = useState(null);
  const [explanation, setExplanation] = useState('');
  const [video, setVideo] = useState('');
  const [published, setPublished] = useState(false);
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewTask, setPreviewTask] = useState(null);
  const [bulk, setBulk] = useState([]);        // [{ file, title, number, audio, status, error }]
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(() => {
    api.adminTrainerType(typeId).then(x => { setT(x); setExplanation(x.explanation || ''); setVideo(x.video_url || ''); setPublished(x.published); })
      .catch(e => setError(e.message));
  }, [typeId]);
  useEffect(load, [load]);

  async function save() {
    setError(''); setMsg(''); setBusy(true);
    try {
      await api.adminUpdateTrainerType(typeId, { explanation, video_url: video, published });
      setMsg('Saved');
      setTimeout(() => setMsg(''), 2000);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  async function removeTask(k) {
    if (!window.confirm(`Delete “${k.title}”? Students’ progress on it is removed too.`)) return;
    await api.adminDeleteTrainerTask(k.id); load();
  }
  async function toggleTask(k) {
    await api.adminUpdateTrainerTask(k.id, { published: !k.published }); load();
  }

  // Several HTML task files at once: titles are read from the files and
  // numbers continue after the existing tasks (Test 4, Test 5…).
  async function pickBulk(list) {
    const files = Array.from(list || []).filter(f => /\.html?$/i.test(f.name));
    if (!files.length) return;
    const start = (t.tasks.reduce((m, k) => Math.max(m, Number(k.number) || 0), 0)) + 1;
    const rows = await Promise.all(files.map(async f => {
      try { const info = await readTestInfo(f, t.skill); return { file: f, title: info.title, audio: info.audio || '', order: info.number, status: 'ready' }; }
      catch { return { file: f, title: f.name.replace(/\.[^.]+$/, ''), audio: '', order: null, status: 'ready' }; }
    }));
    rows.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
    setBulk(rows.map((r, i) => ({ ...r, number: String(start + i) })));
  }
  const setRow = (i, patch) => setBulk(b => b.map((r, j) => j === i ? { ...r, ...patch } : r));
  async function uploadBulk() {
    setBulkBusy(true);
    for (let i = 0; i < bulk.length; i++) {
      const r = bulk[i];
      if (r.status === 'done') continue;
      setRow(i, { status: 'uploading', error: '' });
      try {
        const fd = new FormData();
        fd.append('title', r.title.trim() || `Test ${r.number}`); fd.append('number', r.number); fd.append('mode', 'html');
        fd.append('published', 'true'); fd.append('audio_url', r.audio || ''); fd.append('file', r.file);
        await api.adminCreateTrainerTask(typeId, fd);
        setRow(i, { status: 'done' });
      } catch (e) { setRow(i, { status: 'error', error: e.message }); }
    }
    setBulkBusy(false);
    load();
  }

  if (error && !t) return <div className="error-text">{error}</div>;
  if (!t) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  const badVideo = video.trim() && !youtubeId(video);

  return (
    <div className="atr-editor">
      <Link to="/admin/trainer" className="tr-back icon-text"><ArrowLeft size={15} /> All question types</Link>
      <div className="section-head">
        <div>
          <div className="section-head-title">{t.qtype}</div>
          <div className="section-head-sub">{t.skill === 'listening' ? 'Listening' : 'Reading'} · {t.tasks.length} task{t.tasks.length === 1 ? '' : 's'}</div>
        </div>
        <div className="row-actions">
          <label className="pl-toggle"><input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} /> Visible to students</label>
          <button className="btn" onClick={save} disabled={busy}><Save size={15} /> Save</button>
          {msg && <span className="atr-saved">{msg}</span>}
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}

      <div className="atr-layout">
        <div className="card atr-explain">
          <div className="atr-head-row">
            <strong>1 · Explanation</strong>
            <div className="seg-tabs sm">
              <button className={`seg-tab${!preview ? ' active' : ''}`} onClick={() => setPreview(false)}>Write</button>
              <button className={`seg-tab${preview ? ' active' : ''}`} onClick={() => setPreview(true)}>Preview</button>
            </div>
          </div>
          <div className="field">
            <label>YouTube link (optional)</label>
            <input className="input" value={video} onChange={e => setVideo(e.target.value)} placeholder="https://youtu.be/…" />
            {badVideo && <div className="field-hint" style={{ color: 'var(--bad)' }}>That doesn’t look like a YouTube video link.</div>}
          </div>
          {preview ? (
            <div className="atr-preview">
              {video && <YouTubeEmbed url={video} />}
              <div className="tr-rich">{explanation.trim() ? renderExplanation(explanation) : <p className="tr-muted">Nothing written yet.</p>}</div>
            </div>
          ) : (
            <div className="field">
              <label>Written explanation</label>
              <textarea className="input atr-textarea" rows={16} value={explanation} onChange={e => setExplanation(e.target.value)}
                placeholder={'## What it is\nYou read statements and decide if they agree with the text…\n\n## Strategy\n1. Underline keywords in the statement…\n\n**Common trap:** NOT GIVEN vs FALSE…'} />
              <div className="field-hint">Empty line = new paragraph · “## ” = heading · “- ” = bullet · “1. ” = numbered list · **bold** · *italic* · __underline__ · [link](https://…)</div>
            </div>
          )}
        </div>

        <div className="card atr-tasks">
          <div className="atr-head-row">
            <strong>2 · Practice tasks</strong>
            <div className="row-actions">
              <label className="btn secondary sm" title="Choose several HTML files to add them all at once">
                <Upload size={14} /> Upload files
                <input type="file" accept=".html,.htm" multiple hidden onChange={e => { pickBulk(e.target.files); e.target.value = ''; }} />
              </label>
              <Link className="btn sm" to={`/admin/trainer/${t.id}/task/new`}><Plus size={14} /> New task</Link>
            </div>
          </div>
          {bulk.length > 0 && (
            <div className="bulk-list">
              <div className="bulk-head"><strong>{bulk.length} file{bulk.length > 1 ? 's' : ''} to add</strong><span>{bulk.filter(r => r.status === 'done').length} added</span></div>
              {bulk.map((r, i) => (
                <div key={i} className={`bulk-row ${r.status}`}>
                  <span className="bulk-n">{r.status === 'done' ? <Check size={13} strokeWidth={3} /> : r.status === 'uploading' ? <Loader2 size={13} className="spin" /> : r.status === 'error' ? <X size={13} strokeWidth={3} /> : i + 1}</span>
                  <div className="bulk-main">
                    <input className="input" value={r.title} onChange={e => setRow(i, { title: e.target.value })} disabled={r.status === 'done' || bulkBusy} />
                    <small title={r.file.name}>{r.file.name}{r.error ? ` — ${r.error}` : ''}</small>
                    {t.skill === 'listening' && <input className="input bulk-audio" value={r.audio} onChange={e => setRow(i, { audio: e.target.value })} placeholder="Audio link (optional)" disabled={r.status === 'done' || bulkBusy} />}
                  </div>
                  <input className="input bulk-part" style={{ width: 80 }} value={r.number} onChange={e => setRow(i, { number: e.target.value.replace(/\D/g, '') })} title="Task number (PDF name: Test N)" disabled={r.status === 'done' || bulkBusy} />
                  {r.status !== 'done' && !bulkBusy && <button className="cadm-mini" onClick={() => setBulk(b => b.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={13} /></button>}
                </div>
              ))}
              <div className="row-actions">
                {bulk.some(r => r.status !== 'done')
                  ? <button className="btn sm" onClick={uploadBulk} disabled={bulkBusy}>{bulkBusy ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} Add {bulk.filter(r => r.status !== 'done').length} task{bulk.filter(r => r.status !== 'done').length > 1 ? 's' : ''}</button>
                  : null}
                <button className="btn secondary sm" onClick={() => setBulk([])} disabled={bulkBusy}>{bulk.every(r => r.status === 'done') ? 'Done' : 'Cancel'}</button>
              </div>
            </div>
          )}
          {!t.tasks.length && <p className="tr-muted">No tasks yet. Build one in the question studio or upload an HTML file.</p>}
          <div className="atr-task-list">
            {t.tasks.map(k => (
              <div key={k.id} className={`atr-task${k.published ? '' : ' hidden'}`}>
                <div className="atr-task-main">
                  <strong>{k.title}</strong>
                  <small>{k.mode === 'html' ? <><Code2 size={11} /> HTML file</> : <><Wand2 size={11} /> Studio</>}{k.number != null && <> · PDF name: Test {k.number} - {t.qtype}</>}</small>
                </div>
                <div className="row-actions">
                  <button className={`cadm-pill ${k.published ? 'on' : 'off'}`} onClick={() => toggleTask(k)}>{k.published ? 'Visible' : 'Hidden'}</button>
                  {k.mode === 'builder' && <button className="cadm-mini" onClick={() => setPreviewTask(k)} title="Preview"><Eye size={13} /></button>}
                  {k.mode === 'html' && <a className="cadm-mini" href={`/api/trainer/tasks/${k.id}/file`} target="_blank" rel="noreferrer" title="Open the file"><Eye size={13} /></a>}
                  <button className="cadm-mini" onClick={() => navigate(`/admin/trainer/${t.id}/task/${k.id}`)} aria-label="Edit"><Pencil size={13} /></button>
                  <button className="cadm-mini danger" onClick={() => removeTask(k)} aria-label="Delete"><Trash2 size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {previewTask && <PreviewModal title={previewTask.title} data={previewTask.data} onClose={() => setPreviewTask(null)} />}
    </div>
  );
}

function PreviewModal({ title, data, onClose }) {
  const html = useMemo(() => buildTaskHtml(data, title), [data, title]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel atr-preview-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-panel-head">
          <strong>Preview · {title}</strong>
          <button className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <iframe title="preview" srcDoc={html} />
      </div>
    </div>
  );
}

// ---------------- Question studio ----------------
const blankItem = () => ({ text: '', answer: '', options: '' });

export function AdminTrainerTask() {
  const { typeId, taskId } = useParams();
  const navigate = useNavigate();
  const isNew = taskId === 'new';
  const [type, setType] = useState(null);
  const [title, setTitle] = useState('');
  const [number, setNumber] = useState('');
  const [published, setPublished] = useState(true);
  const [mode, setMode] = useState('builder');
  const [audio, setAudio] = useState('');
  const [data, setData] = useState({ start: 1, passage: { title: '', text: '' }, transcript: '', groups: [] });
  const [file, setFile] = useState(null);
  const [hasFile, setHasFile] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    api.adminTrainerType(typeId).then(t => {
      setType(t);
      if (isNew) {
        const n = t.tasks.length + 1;
        setTitle(`Test ${n}`); setNumber(String(n));
        setData(d => ({ ...d, groups: [{ kind: guessKind(t.qtype), title: '', instruction: DEFAULT_INSTRUCTIONS[guessKind(t.qtype)], options: '', items: [blankItem(), blankItem(), blankItem()] }] }));
        return;
      }
      const k = t.tasks.find(x => String(x.id) === String(taskId));
      if (!k) { setError('Task not found'); return; }
      setTitle(k.title); setNumber(k.number == null ? '' : String(k.number)); setPublished(k.published);
      setMode(k.mode); setAudio(k.audio_url || ''); setHasFile(k.has_file);
      setData({ start: 1, passage: { title: '', text: '' }, transcript: '', groups: [], ...(k.data || {}) });
    }).catch(e => setError(e.message));
  }, [typeId, taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const numbered = useMemo(() => numberGroups(data), [data]);
  const setGroup = (gi, patch) => setData(d => ({ ...d, groups: d.groups.map((g, i) => i === gi ? { ...g, ...patch } : g) }));
  const setItem = (gi, ii, patch) => setData(d => ({ ...d, groups: d.groups.map((g, i) => i !== gi ? g : { ...g, items: g.items.map((it, j) => j === ii ? { ...it, ...patch } : it) }) }));
  const addGroup = () => setData(d => ({ ...d, groups: [...d.groups, { kind: 'gap', title: '', instruction: DEFAULT_INSTRUCTIONS.gap, options: '', items: [blankItem()] }] }));
  const moveGroup = (gi, dir) => setData(d => {
    const g = [...d.groups]; const j = gi + dir; if (j < 0 || j >= g.length) return d;
    [g[gi], g[j]] = [g[j], g[gi]]; return { ...d, groups: g };
  });

  function bulkAdd(gi, text) {
    const items = text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(.*?)\s*(?:=|→|->)\s*([^=]+)$/);
      return m ? { text: m[1].trim(), answer: m[2].trim(), options: '' } : { text: l, answer: '', options: '' };
    });
    if (!items.length) return;
    setData(d => ({ ...d, groups: d.groups.map((g, i) => i !== gi ? g : { ...g, items: [...g.items.filter(it => it.text.trim() || it.answer.trim()), ...items] }) }));
  }

  async function save() {
    setError(''); setBusy(true);
    try {
      let body;
      if (mode === 'html') {
        body = new FormData();
        body.append('title', title); body.append('number', number); body.append('mode', 'html');
        body.append('published', String(published)); body.append('audio_url', audio);
        if (file) body.append('file', file);
      } else {
        const clean = { ...data, groups: data.groups.map(g => ({ ...g, items: g.items.filter(it => it.text.trim() || it.answer.trim()) })).filter(g => g.items.length) };
        const missing = numberGroups(clean).flatMap(g => g.items.filter(it => !String(it.answer || '').trim()).map(it => it.nums[0]));
        if (missing.length) throw new Error(`Add the correct answer for question${missing.length > 1 ? 's' : ''} ${missing.slice(0, 8).join(', ')}.`);
        body = { title, number, mode: 'builder', published, audio_url: audio, data: clean };
      }
      if (isNew) await api.adminCreateTrainerTask(typeId, body);
      else await api.adminUpdateTrainerTask(taskId, body);
      navigate(`/admin/trainer/${typeId}`);
    } catch (e) { setError(e.message); setBusy(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }

  if (!type) return error ? <div className="error-text">{error}</div> : <div className="test-item-skeleton" style={{ height: 300 }} />;
  const listening = type.skill === 'listening';

  return (
    <div className="atr-studio">
      <Link to={`/admin/trainer/${typeId}`} className="tr-back icon-text"><ArrowLeft size={15} /> {type.qtype}</Link>
      <div className="section-head">
        <div>
          <div className="section-head-title">{isNew ? 'New task' : 'Edit task'} · {type.qtype}</div>
          <div className="section-head-sub">Students do it in the Analysis Studio: no timer, they check when ready. The PDF is named “Test {number || 'N'} - {type.qtype}”.</div>
        </div>
        <div className="row-actions">
          {mode === 'builder' && <button className="btn secondary" onClick={() => setPreview(true)}><Eye size={15} /> Preview</button>}
          <button className="btn" onClick={save} disabled={busy}>{busy ? <Loader2 className="spin" size={15} /> : <Save size={15} />} Save task</button>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}

      <div className="card atr-basics">
        <div className="atr-row">
          <div className="field" style={{ flex: 2, minWidth: 200 }}><label>Title</label><input className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Test 3" /></div>
          <div className="field" style={{ width: 130 }}><label>Test number</label><input className="input" value={number} onChange={e => setNumber(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" /></div>
          <label className="pl-toggle" style={{ alignSelf: 'center' }}><input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} /> Visible</label>
        </div>
        {listening && (
          <div className="field"><label>Audio link (mp3 or Google Drive)</label><input className="input" value={audio} onChange={e => setAudio(e.target.value)} placeholder="https://…" />
            <div className="field-hint">Students get a full player: pause, rewind, skip and speed.</div></div>
        )}
        <div className="seg-tabs">
          <button className={`seg-tab${mode === 'builder' ? ' active' : ''}`} onClick={() => setMode('builder')}><Wand2 size={14} /> Question studio</button>
          <button className={`seg-tab${mode === 'html' ? ' active' : ''}`} onClick={() => setMode('html')}><Upload size={14} /> Upload HTML</button>
        </div>
      </div>

      {mode === 'html' ? (
        <div className="card atr-html">
          <div className="field">
            <label>HTML test file</label>
            <input type="file" accept=".html,.htm,text/html" onChange={e => setFile(e.target.files?.[0] || null)} />
            <div className="field-hint">
              {hasFile && !file ? 'A file is uploaded — choose another to replace it. ' : ''}
              Same format as the practice tests: the file defines <code>ANSWERS</code>, <code>PART_QS</code>, <code>getUserAnswer()</code>, <code>isCorrect()</code> and <code>checkAnswers()</code>.
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="card atr-source">
            {listening ? (
              <div className="field"><label>Transcript (optional — students can open it to find paraphrases and distractors)</label>
                <textarea className="input" rows={8} value={data.transcript || ''} onChange={e => setData(d => ({ ...d, transcript: e.target.value }))} placeholder="Paste the audio script. Empty line = new paragraph." /></div>
            ) : (
              <>
                <div className="field"><label>Passage title</label><input className="input" value={data.passage?.title || ''} onChange={e => setData(d => ({ ...d, passage: { ...d.passage, title: e.target.value } }))} placeholder="The secret life of bees" /></div>
                <div className="field"><label>Passage</label>
                  <textarea className="input atr-passage" rows={14} value={data.passage?.text || ''} onChange={e => setData(d => ({ ...d, passage: { ...d.passage, text: e.target.value } }))}
                    placeholder={'Paste the text. Empty line = new paragraph.\nFor lettered paragraphs start them with [A], [B]…'} />
                  <div className="field-hint">{(data.passage?.text || '').trim().split(/\s+/).filter(Boolean).length} words · **bold** and *italic* work</div>
                </div>
              </>
            )}
            <div className="field" style={{ width: 170 }}><label>First question number</label>
              <input className="input" type="number" min={1} max={40} value={data.start || 1} onChange={e => setData(d => ({ ...d, start: parseInt(e.target.value, 10) || 1 }))} /></div>
          </div>

          {numbered.map((g, gi) => (
            <div className="card atr-group-card" key={gi}>
              <div className="atr-group-head">
                <strong>Questions {g.from}{g.to > g.from ? `–${g.to}` : ''}</strong>
                <select className="input" value={g.kind} onChange={e => {
                  const kind = e.target.value;
                  const prev = data.groups[gi];
                  const keep = prev.instruction && !Object.values(DEFAULT_INSTRUCTIONS).includes(prev.instruction);
                  setGroup(gi, { kind, instruction: keep ? prev.instruction : DEFAULT_INSTRUCTIONS[kind] });
                }}>
                  {GROUP_KINDS.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
                <span className="row-actions">
                  <button className="cadm-mini" onClick={() => moveGroup(gi, -1)} disabled={gi === 0} aria-label="Move up"><ChevronUp size={14} /></button>
                  <button className="cadm-mini" onClick={() => moveGroup(gi, 1)} disabled={gi === numbered.length - 1} aria-label="Move down"><ChevronDown size={14} /></button>
                  <button className="cadm-mini danger" onClick={() => setData(d => ({ ...d, groups: d.groups.filter((_, i) => i !== gi) }))} aria-label="Delete group"><Trash2 size={13} /></button>
                </span>
              </div>
              <div className="field"><label>Instruction</label><textarea className="input" rows={2} value={g.instruction || ''} onChange={e => setGroup(gi, { instruction: e.target.value })} /></div>
              <div className="field"><label>Heading above the questions (optional)</label><input className="input" value={g.title || ''} onChange={e => setGroup(gi, { title: e.target.value })} placeholder={g.kind === 'gap' ? 'e.g. The life cycle of a bee' : 'e.g. List of headings'} /></div>
              {g.kind === 'match' && (
                <div className="field"><label>Options — one per line, starting with its letter/number</label>
                  <textarea className="input" rows={5} value={g.options || ''} onChange={e => setGroup(gi, { options: e.target.value })} placeholder={'A  Dr Smith\nB  Prof. Lee\nC  Ms Khan\n\n(headings: i  The cost of… / ii  A new…)'} /></div>
              )}
              <div className="atr-items">
                {g.items.map((it, ii) => (
                  <div className="atr-item" key={ii}>
                    <span className="atr-qn">{it.nums.length > 1 ? `${it.nums[0]}–${it.nums[it.nums.length - 1]}` : it.nums[0]}</span>
                    <div className="atr-item-main">
                      <textarea className="input" rows={1} value={it.text} onChange={e => setItem(gi, ii, { text: e.target.value })}
                        placeholder={g.kind === 'gap' ? 'Bees visit up to ___ flowers a day  (___ = the gap)' : g.kind === 'match' ? 'Paragraph B  /  the statement to match' : 'Question / statement'} />
                      {(g.kind === 'single' || g.kind === 'multi') && (
                        <textarea className="input atr-opts" rows={4} value={it.options || ''} onChange={e => setItem(gi, ii, { options: e.target.value })} placeholder={'A  first option\nB  second option\nC  …'} />
                      )}
                    </div>
                    <div className="atr-answer">
                      {g.kind === 'tfng' || g.kind === 'ynng' ? (
                        <select className="input" value={it.answer} onChange={e => setItem(gi, ii, { answer: e.target.value })}>
                          <option value="">Answer…</option>
                          {(g.kind === 'tfng' ? ['TRUE', 'FALSE', 'NOT GIVEN'] : ['YES', 'NO', 'NOT GIVEN']).map(o => <option key={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input className="input" value={it.answer} onChange={e => setItem(gi, ii, { answer: e.target.value })}
                          placeholder={g.kind === 'gap' ? 'answer / alt' : g.kind === 'multi' ? 'B, D' : 'A'} />
                      )}
                    </div>
                    <button className="cadm-mini danger" onClick={() => setGroup(gi, { items: data.groups[gi].items.filter((_, j) => j !== ii) })} aria-label="Remove question"><X size={13} /></button>
                  </div>
                ))}
              </div>
              <div className="atr-group-foot">
                <button className="btn secondary sm" onClick={() => setGroup(gi, { items: [...data.groups[gi].items, blankItem()] })}><Plus size={13} /> Question</button>
                {['gap', 'tfng', 'ynng', 'match'].includes(g.kind) && <BulkAdd onAdd={text => bulkAdd(gi, text)} kind={g.kind} />}
              </div>
              {g.kind === 'gap' && <div className="field-hint">Several correct answers: separate with “/” (colour/color). Optional words in brackets: “(the) river”.</div>}
            </div>
          ))}
          <button className="btn secondary atr-add-group" onClick={addGroup}><Plus size={15} /> Add a group of questions</button>
        </>
      )}
      {preview && <PreviewModal title={title} data={data} onClose={() => setPreview(false)} />}
    </div>
  );
}

function BulkAdd({ onAdd, kind }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open) return <button className="btn secondary sm" onClick={() => setOpen(true)}><FileText size={13} /> Paste many</button>;
  return (
    <div className="atr-bulk">
      <textarea className="input" rows={4} autoFocus value={text} onChange={e => setText(e.target.value)}
        placeholder={kind === 'gap' ? 'One per line:  Bees can see ___ light = ultraviolet' : kind === 'match' ? 'One per line:  Paragraph A = iv' : 'One per line:  Bees sleep at night = TRUE'} />
      <div className="row-actions">
        <button className="btn secondary sm" onClick={() => { setOpen(false); setText(''); }}>Cancel</button>
        <button className="btn sm" onClick={() => { onAdd(text); setText(''); setOpen(false); }}>Add</button>
      </div>
    </div>
  );
}

function guessKind(qtype) {
  const q = qtype.toLowerCase();
  if (q.includes('true')) return 'tfng';
  if (q.includes('yes')) return 'ynng';
  if (q.includes('two answers')) return 'multi';
  if (q.includes('multiple choice')) return 'single';
  if (q.includes('matching') || q.includes('labelling')) return 'match';
  return 'gap';
}
