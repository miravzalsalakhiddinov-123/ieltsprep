import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Replace, MessageSquare, Trash2, Save, Send, EyeOff, FileText, ChevronDown, Volume2, CheckCircle2,
  PenSquare, Loader2, X
} from 'lucide-react';
import { api } from '../../api/client';
import CorrectedText, { AnnotationList } from '../../components/CorrectedText';
import AudioRecorder from '../../components/AudioRecorder';
import { WRITING_CRITERIA, BAND_STEPS, writingBands, fmtBand } from '../../utils/criteria';

const fmtDate = d => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ---------------- List ----------------
function StudioList() {
  const [filter, setFilter] = useState('todo');
  const [rows, setRows] = useState(null);
  const navigate = useNavigate();
  useEffect(() => { setRows(null); api.writingQueue(filter).then(setRows).catch(() => setRows([])); }, [filter]);

  const FILTERS = [['todo', 'To correct'], ['draft', 'Drafts'], ['published', 'Published'], ['all', 'All']];
  return (
    <div>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Correction Studio</div>
          <div className="welcome-sub">Mark up essays, score each criterion, add voice feedback, then publish to the student.</div>
        </div>
      </div>
      <div className="card">
        <div className="seg-tabs" style={{ marginBottom: 14 }}>
          {FILTERS.map(([k, l]) => <button key={k} className={'seg-tab' + (filter === k ? ' active' : '')} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
        <table className="simple-table">
          <thead><tr><th>Student</th><th>Test</th><th>Words</th><th>Submitted</th><th>Status</th><th>Band</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}><Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> Loading…</td></tr>}
            {rows && rows.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>{filter === 'todo' ? 'All caught up — nothing to correct.' : 'Nothing here.'}</td></tr>}
            {(rows || []).map(r => (
              <tr key={r.attempt_id} className="clickable-row" onClick={() => navigate(`/admin/studio/${r.attempt_id}`)}>
                <td style={{ fontWeight: 600 }}>{r.student_name}</td>
                <td>{r.test_title || '—'}{r.mock_id ? <span className="badge neutral" style={{ marginLeft: 6 }}>Mock</span> : null}{r.course_title ? <span className="badge accent" style={{ marginLeft: 6 }}>Course · {r.course_title}</span> : null}</td>
                <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{[r.task1_words != null && `T1 ${r.task1_words}`, r.task2_words != null && `T2 ${r.task2_words}`].filter(Boolean).join(' · ') || '—'}</td>
                <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{fmtDate(r.finished_at)}</td>
                <td>
                  {r.review_status === 'published' ? <span className="badge reviewed">Published</span>
                    : r.review_status === 'draft' ? <span className="badge accent">Draft</span>
                    : r.attempt_status === 'pending_review' ? <span className="badge pending">To correct</span>
                    : <span className="badge neutral">Graded (no markup)</span>}
                </td>
                <td style={{ fontWeight: 700 }}>{fmtBand(r.overall_band ?? r.band_final)}</td>
                <td><button className="btn secondary sm"><PenSquare size={13} strokeWidth={2} /> Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Selection → offsets ----------------
function pointOffset(container, node, off) {
  const el = node.nodeType === 3 ? node.parentElement : node;
  if (!el || !container.contains(el)) return null;
  if (el.closest('[data-ann]')) return { overlap: true };
  const span = el.closest('[data-start]');
  if (!span) {
    // Selection edge on the container itself: off = child index.
    if (el === container) {
      const child = container.childNodes[off] || null;
      if (!child) return { pos: null, end: true };
      if (child.dataset?.start != null) return { pos: Number(child.dataset.start) };
      return { overlap: true };
    }
    return null;
  }
  const base = Number(span.dataset.start);
  if (node.nodeType === 3) return { pos: base + off };
  return { pos: off === 0 ? base : base + span.textContent.length };
}

function readSelection(container, text, annotations) {
  const sel = window.getSelection?.();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;
  const a = pointOffset(container, range.startContainer, range.startOffset);
  const b = pointOffset(container, range.endContainer, range.endOffset);
  if (!a || !b) return null;
  if (a.overlap || b.overlap) return { error: 'That selection overlaps an existing mark. Remove or edit that mark first.' };
  let start = a.pos ?? 0;
  let end = b.end ? text.length : b.pos;
  if (end == null || end <= start) return null;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end <= start) return null;
  if (annotations.some(x => x.start < end && x.end > start)) return { error: 'That selection overlaps an existing mark. Remove or edit that mark first.' };
  return { start, end, quote: text.slice(start, end) };
}

// ---------------- Editor ----------------
function StudioEditor({ attemptId }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tasks, setTasks] = useState({});
  const [comment, setComment] = useState('');
  const [task, setTask] = useState('task2');
  const [status, setStatus] = useState(null); // draft | published | null
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState('');
  const [hasAudio, setHasAudio] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioKey, setAudioKey] = useState(0);
  const [sel, setSel] = useState(null);
  const [draftKind, setDraftKind] = useState(null);
  const [draftText, setDraftText] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [promptOpen, setPromptOpen] = useState(true);
  const essayRef = useRef(null);

  useEffect(() => {
    api.writingReview(attemptId).then(d => {
      setData(d);
      const has1 = d.texts.task1 != null;
      const has2 = d.texts.task2 != null;
      setTask(has1 ? 'task1' : 'task2');
      const base = {};
      if (has1) base.task1 = { criteria: {}, annotations: [] };
      if (has2) base.task2 = { criteria: {}, annotations: [] };
      const saved = d.review?.tasks || {};
      for (const k of Object.keys(base)) base[k] = { criteria: { ...(saved[k]?.criteria || {}) }, annotations: saved[k]?.annotations || [] };
      setTasks(base);
      setComment(d.review?.general_comment || '');
      setStatus(d.review?.status || null);
      setHasAudio(!!d.review?.has_audio);
    }).catch(err => setError(err.message || 'Could not load this attempt.'));
  }, [attemptId]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const text = data?.texts?.[task] || '';
  const anns = tasks[task]?.annotations || [];
  const bands = useMemo(() => data ? writingBands(tasks, data.texts.task1 != null, data.texts.task2 != null) : {}, [tasks, data]);

  const update = useCallback(fn => { setTasks(prev => fn(structuredClone(prev))); setDirty(true); }, []);

  function onMouseUp() {
    if (!essayRef.current) return;
    const r = readSelection(essayRef.current, text, anns);
    if (r) { setSel(r); setDraftKind(null); setDraftText(r.quote || ''); setDraftNote(''); setEditing(null); }
  }

  function addAnnotation() {
    if (!sel || sel.error || !draftKind) return;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    update(t => {
      t[task].annotations.push({ id, start: sel.start, end: sel.end, kind: draftKind, text: draftKind === 'fix' ? draftText : undefined, note: draftNote.trim() });
      return t;
    });
    setActiveId(id);
    setSel(null); setDraftKind(null);
    window.getSelection?.().removeAllRanges();
  }

  function removeAnnotation(id) {
    update(t => { t[task].annotations = t[task].annotations.filter(a => a.id !== id); return t; });
    if (editing?.id === id) setEditing(null);
  }

  function saveEdit() {
    update(t => {
      t[task].annotations = t[task].annotations.map(a => a.id === editing.id ? { ...a, text: a.kind === 'fix' ? editing.text : undefined, note: editing.note } : a);
      return t;
    });
    setEditing(null);
  }

  function setCriterion(k, v) {
    update(t => { t[task].criteria[k] = v === '' ? null : Number(v); return t; });
  }

  async function save(quiet) {
    setSaving(true); setError('');
    try {
      const r = await api.saveWritingReview(attemptId, { tasks, general_comment: comment });
      setStatus(r.status);
      setDirty(false);
      if (!quiet) { setFlash('Saved'); setTimeout(() => setFlash(''), 1800); }
      return true;
    } catch (err) {
      setError(err.message || 'Could not save.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (bands.overall == null) { setError('Score all four criteria for every task before publishing.'); return; }
    if (!(await save(true))) return;
    setSaving(true);
    try {
      await api.publishWritingReview(attemptId);
      setStatus('published');
      setFlash(status === 'published' ? 'Updated for the student' : 'Published — the student has been notified');
      setTimeout(() => setFlash(''), 2600);
    } catch (err) {
      setError(err.message || 'Could not publish.');
    } finally {
      setSaving(false);
    }
  }

  async function unpublish() {
    if (!confirm('Hide this correction from the student again?')) return;
    await api.unpublishWritingReview(attemptId);
    setStatus('draft');
  }

  async function onAudio(file) {
    if (!file) return;
    setAudioBusy(true); setError('');
    try {
      const fd = new FormData(); fd.append('audio', file);
      await api.uploadWritingAudio(attemptId, fd);
      setHasAudio(true); setAudioKey(k => k + 1);
    } catch (err) {
      setError(err.message || 'Could not upload the recording.');
    } finally {
      setAudioBusy(false);
    }
  }

  async function removeAudio() {
    if (!confirm('Delete the voice feedback?')) return;
    await api.deleteWritingAudio(attemptId);
    setHasAudio(false);
  }

  if (error && !data) return <div className="card"><p style={{ margin: 0 }}>{error}</p></div>;
  if (!data) return <div className="page-loading"><div className="test-item-skeleton lg" /><div className="test-item-skeleton block" /></div>;

  const taskKeys = ['task1', 'task2'].filter(k => data.texts[k] != null);
  const crit = tasks[task]?.criteria || {};

  return (
    <div className="studio">
      <button type="button" className="back-link" onClick={() => { if (!dirty || confirm('Leave without saving?')) navigate('/admin/studio'); }}>
        <ArrowLeft size={14} strokeWidth={2.2} /> Correction Studio
      </button>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">{data.student_name}</div>
          <div className="welcome-sub">{data.course ? `${data.course.title} · ` : ''}{data.test_title || 'Writing'} · submitted {fmtDate(data.finished_at)}{data.band_estimate != null ? ` · auto-estimate ${fmtBand(data.band_estimate)}` : ''}</div>
          {data.versions?.length > 1 && (
            <div className="studio-versions">
              {data.versions.map(v => (
                <button key={v.id} type="button" className={`cadm-pill ${v.id === data.attempt_id ? 'on' : 'off'}`}
                  onClick={() => { if (v.id !== data.attempt_id && (!dirty || confirm('Leave without saving?'))) navigate(`/admin/studio/${v.id}`); }}>
                  v{v.version}{v.overall_band != null ? ` · ${fmtBand(v.overall_band)}` : ''}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="studio-status">
          {status === 'published' ? <span className="badge reviewed"><CheckCircle2 size={11} strokeWidth={2.4} /> Published</span>
            : status === 'draft' ? <span className="badge accent">Draft</span> : <span className="badge pending">Not started</span>}
          {dirty && <span className="studio-unsaved">Unsaved changes</span>}
          {flash && <span className="studio-flash">{flash}</span>}
        </div>
      </div>

      {taskKeys.length > 1 && (
        <div className="seg-tabs halves" style={{ marginBottom: 14 }}>
          {taskKeys.map(k => (
            <button key={k} className={'seg-tab' + (task === k ? ' active' : '')} onClick={() => { setTask(k); setSel(null); setEditing(null); setActiveId(null); }}>
              {k === 'task1' ? 'Task 1' : 'Task 2'} <span className="seg-tab-band">{fmtBand(bands[k])}</span>
            </button>
          ))}
        </div>
      )}

      <div className="studio-layout">
        <div className="studio-main">
          {data.prompts[task] && (
            <div className="card" style={{ marginBottom: 14 }}>
              <button type="button" className="dropdown-toggle" onClick={() => setPromptOpen(o => !o)}>
                <h3 style={{ margin: 0 }} className="icon-text"><FileText size={15} strokeWidth={2.2} style={{ color: 'var(--text-muted)' }} /> Question</h3>
                <ChevronDown size={18} strokeWidth={2.2} className={promptOpen ? 'dropdown-chevron open' : 'dropdown-chevron'} />
              </button>
              {promptOpen && (
                <>
                  <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0 0', fontSize: 14 }}>{data.prompts[task]}</p>
                  {task === 'task1' && data.has_task1_image && data.test_id && <img className="writing-task-image" src={`/api/tests/${data.test_id}/task1-image`} alt="Task 1 visual" />}
                  {(data.prompt_images || []).map(src => <img key={src} className="writing-task-image" src={src} alt="Task visual" />)}
                </>
              )}
            </div>
          )}

          <div className="card essay-card">
            <div className="studio-toolbar">
              {!sel && <span className="studio-toolbar-hint">Select words in the essay to correct them or leave a comment.</span>}
              {sel?.error && <span className="studio-toolbar-hint" style={{ color: 'var(--bad)' }}>{sel.error}</span>}
              {sel && !sel.error && (
                <div className="studio-sel">
                  <div className="studio-sel-quote">“{sel.quote.length > 90 ? sel.quote.slice(0, 90) + '…' : sel.quote}”</div>
                  {!draftKind ? (
                    <div className="studio-sel-actions">
                      <button className="btn sm" onClick={() => setDraftKind('fix')}><Replace size={13} strokeWidth={2.2} /> Correct</button>
                      <button className="btn secondary sm" onClick={() => setDraftKind('comment')}><MessageSquare size={13} strokeWidth={2.2} /> Comment</button>
                      <button className="btn secondary sm" onClick={() => setSel(null)} aria-label="Cancel"><X size={13} strokeWidth={2.4} /></button>
                    </div>
                  ) : (
                    <div className="studio-sel-form">
                      {draftKind === 'fix' && (
                        <input className="input" autoFocus value={draftText} onChange={e => setDraftText(e.target.value)}
                          placeholder="Correct version (leave empty to delete the words)"
                          onKeyDown={e => { if (e.key === 'Enter') addAnnotation(); }} />
                      )}
                      <input className="input" autoFocus={draftKind === 'comment'} value={draftNote} onChange={e => setDraftNote(e.target.value)}
                        placeholder={draftKind === 'fix' ? 'Why? (optional, e.g. "subject–verb agreement")' : 'Your comment'}
                        onKeyDown={e => { if (e.key === 'Enter') addAnnotation(); }} />
                      <div className="studio-sel-actions">
                        <button className="btn sm" onClick={addAnnotation} disabled={draftKind === 'comment' && !draftNote.trim()}>Add {draftKind === 'fix' ? 'correction' : 'comment'}</button>
                        <button className="btn secondary sm" onClick={() => setDraftKind(null)}>Back</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div onMouseUp={onMouseUp} onTouchEnd={() => setTimeout(onMouseUp, 0)}>
              <CorrectedText ref={essayRef} text={text} annotations={anns} activeId={activeId} onPick={setActiveId} className="selectable" />
            </div>
            <div className="essay-foot">{text.trim() ? text.trim().split(/\s+/).length : 0} words · {anns.length} mark{anns.length === 1 ? '' : 's'}</div>
          </div>

          <div className="card" style={{ marginTop: 14 }}>
            <h3>Corrections & comments ({anns.length})</h3>
            <AnnotationList
              text={text} annotations={anns} activeId={activeId}
              onPick={id => { setActiveId(id); const a = anns.find(x => x.id === id); if (a) setEditing({ id, text: a.text || '', note: a.note || '', kind: a.kind }); }}
              empty="No marks on this task yet."
              renderActions={a => (
                <button className="btn secondary sm" onClick={() => removeAnnotation(a.id)} aria-label="Delete mark"><Trash2 size={12} strokeWidth={2} /></button>
              )}
            />
            {editing && (
              <div className="studio-edit">
                <div className="studio-edit-title">Edit mark {anns.findIndex(a => a.id === editing.id) + 1}</div>
                {editing.kind === 'fix' && <input className="input" value={editing.text} onChange={e => setEditing({ ...editing, text: e.target.value })} placeholder="Correct version" />}
                <input className="input" value={editing.note} onChange={e => setEditing({ ...editing, note: e.target.value })} placeholder={editing.kind === 'fix' ? 'Why? (optional)' : 'Comment'} />
                <div className="studio-sel-actions">
                  <button className="btn sm" onClick={saveEdit}>Save</button>
                  <button className="btn secondary sm" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="studio-side">
          <div className="card">
            <h3>{task === 'task1' ? 'Task 1' : 'Task 2'} criteria</h3>
            <div className="crit-inputs">
              {WRITING_CRITERIA.map(c => (
                <label className="crit-input" key={c.key}>
                  <span className="crit-input-label"><b>{c.short[task]}</b> {c.label[task]}</span>
                  <select className="input" value={crit[c.key] ?? ''} onChange={e => setCriterion(c.key, e.target.value)}>
                    <option value="">—</option>
                    {BAND_STEPS.map(b => <option key={b} value={b}>{b.toFixed(1)}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="studio-bands">
              {taskKeys.map(k => (
                <div key={k} className={k === task ? 'current' : ''}><span>{k === 'task1' ? 'Task 1' : 'Task 2'}</span><strong>{fmtBand(bands[k])}</strong></div>
              ))}
              <div className="overall"><span>Overall</span><strong>{fmtBand(bands.overall)}</strong></div>
            </div>
            <div className="field-hint">Each task band is the average of its four criteria, rounded down to the half band. {taskKeys.length > 1 ? 'Overall weights Task 2 twice as much as Task 1, rounded down.' : ''}</div>
          </div>

          <div className="card">
            <h3>Overall comment</h3>
            <textarea className="input" rows={5} value={comment} onChange={e => { setComment(e.target.value); setDirty(true); }}
              placeholder="Strengths, the main things to work on, and a target for next time." />
          </div>

          <div className="card">
            <h3 className="icon-text" style={{ gap: 8 }}><Volume2 size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> Voice feedback</h3>
            <p className="card-sub">Uploaded straight away; the student hears it once you publish.</p>
            <AudioRecorder
              key={audioKey}
              value={null}
              onChange={onAudio}
              existingSrc={hasAudio ? `/api/writing/reviews/${attemptId}/audio?v=${audioKey}` : null}
              onRemoveExisting={removeAudio}
              disabled={audioBusy ? 'uploading' : false}
            />
          </div>

          {error && <div className="error-text">{error}</div>}
          <div className="studio-actions">
            <button className="btn secondary" onClick={() => save(false)} disabled={saving || !dirty}><Save size={14} strokeWidth={2.2} /> Save draft</button>
            <button className="btn ok" onClick={publish} disabled={saving}>
              {saving ? <Loader2 size={14} className="spin" /> : <Send size={14} strokeWidth={2.2} />} {status === 'published' ? 'Update for student' : 'Publish to student'}
            </button>
            {status === 'published' && <button className="btn secondary sm" onClick={unpublish}><EyeOff size={13} strokeWidth={2} /> Unpublish</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminStudio() {
  const { attemptId } = useParams();
  return attemptId ? <StudioEditor key={attemptId} attemptId={attemptId} /> : <StudioList />;
}
