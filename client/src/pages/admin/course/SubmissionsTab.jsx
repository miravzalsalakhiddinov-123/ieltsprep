import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X, PenSquare, ChevronDown, Eye } from 'lucide-react';
import { api } from '../../../api/client';
import Blocks from '../../../components/course/Blocks';
import { fmtBand } from '../../../utils/criteria';

const fmt = d => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function MarkToggle({ value, onChange }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      <button type="button" className={`cadm-mini${value === true ? ' on-ok' : ''}`} style={value === true ? { background: 'var(--ok)', color: '#fff', borderColor: 'var(--ok)' } : null} onClick={() => onChange(value === true ? null : true)} aria-label="Correct"><Check size={13} strokeWidth={2.6} /></button>
      <button type="button" className="cadm-mini" style={value === false ? { background: 'var(--bad)', color: '#fff', borderColor: 'var(--bad)' } : null} onClick={() => onChange(value === false ? null : false)} aria-label="Wrong"><X size={13} strokeWidth={2.6} /></button>
    </span>
  );
}

function Submission({ s, course, reload }) {
  const [open, setOpen] = useState(false);
  const initialMarks = (s.items || []).map((it, i) => Array.from({ length: it.inputs || 1 }, (_, j) => s.result?.correct?.[i]?.[j] ?? null));
  const [marks, setMarks] = useState(initialMarks);
  const [feedback, setFeedback] = useState(s.feedback || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    setBusy(true); setErr('');
    try { await api.adminAttemptFeedback(s.id, { feedback, marks: s.type === 'short' ? marks : undefined }); reload(); }
    catch (e) { setErr(e.message); setBusy(false); }
  }

  const statusBadge = s.type === 'writing'
    ? (s.review_status === 'published' ? <span className="badge reviewed">Corrected · {fmtBand(s.overall_band)}</span> : <span className="badge pending">Waiting for correction</span>)
    : s.status === 'submitted' ? <span className="badge pending">To check</span> : s.status === 'reviewed' ? <span className="badge reviewed">Checked</span> : <span className="badge reviewed">Auto-marked</span>;

  return (
    <div className="ce-version" style={{ border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}>
      <button className="ce-version-row" onClick={() => setOpen(o => !o)}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b>{s.student_name}</b> · {s.exercise_title}{s.version > 1 ? ` (v${s.version})` : ''}
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.lesson_title} · {fmt(s.submitted_at)}</div>
        </span>
        {s.max_score ? <span className="ce-version-band">{s.score}/{s.max_score}</span> : null}
        {statusBadge}
        <ChevronDown size={15} className={open ? 'dropdown-chevron open' : 'dropdown-chevron'} />
      </button>
      {open && (
        <div className="ce-version-body">
          {s.type === 'writing' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="ce-submitted-text" style={{ maxHeight: 260, overflow: 'auto' }}>{s.answers?.text}</div>
              <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
                <Link className="btn sm" to={`/admin/studio/${s.writing_attempt_id}`}><PenSquare size={13} /> {s.review_status === 'published' ? 'Open correction' : 'Correct in the Studio'}</Link>
              </div>
            </div>
          ) : (
            <>
              {s.type === 'short' && (
                <div className="cadm-sub-answers">
                  {(s.items || []).map((it, i) => (
                    <div key={i} className="cadm-sub-answer">
                      <div className="q">Question {i + 1}</div>
                      {it.prompt?.length > 0 && <div style={{ fontSize: 13.5, marginBottom: 6 }}><Blocks blocks={it.prompt.filter(b => b.type !== 'image')} courseId={course.id} /></div>}
                      {Array.from({ length: it.inputs || 1 }, (_, j) => (
                        <div key={j} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 4 }}>
                          <div style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', minHeight: 32 }}>{s.answers?.items?.[i]?.[j] || <span style={{ color: 'var(--text-muted)' }}>(empty)</span>}</div>
                          <MarkToggle value={marks[i]?.[j] ?? null} onChange={v => setMarks(m => { const n = m.map(r => [...r]); n[i][j] = v; return n; })} />
                        </div>
                      ))}
                      {it.answers?.some(a => a?.length) && <div style={{ fontSize: 12, color: 'var(--ok)', marginTop: 4 }}>Key: {it.answers.map(a => (a || []).join(' / ') || '—').join(' · ')}</div>}
                    </div>
                  ))}
                </div>
              )}
              {s.type === 'order' && (
                <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
                  {(s.answers?.order || []).map((o, p) => (
                    <li key={p} style={{ color: s.result?.positions?.[p] === false ? 'var(--bad)' : undefined }}>{s.options?.[o]}</li>
                  ))}
                </ol>
              )}
              {s.type === 'choice' && <div className="card-sub" style={{ margin: 0 }}>Marked automatically: {s.score}/{s.max_score}.</div>}
              <div className="field" style={{ margin: '12px 0 8px' }}><label>Feedback for the student</label>
                <textarea className="input" rows={3} value={feedback} onChange={e => setFeedback(e.target.value)} /></div>
              {err && <div className="error-text">{err}</div>}
              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <Link className="btn secondary sm" to={`/admin/courses/preview/${course.slug}/lessons/${s.lesson_id}?exercise=${s.exercise_id}`}><Eye size={13} /> View in lesson</Link>
                <button className="btn sm" disabled={busy} onClick={save}>{s.status === 'reviewed' ? 'Update & notify' : 'Save & notify student'}</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function SubmissionsTab({ course }) {
  const [status, setStatus] = useState('submitted');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.adminCourseSubmissions(course.id, status).then(setList).catch(e => setError(e.message));
  useEffect(() => { setList(null); load(); }, [course.id, status]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="seg-tabs" style={{ marginBottom: 12 }}>
        {[['submitted', 'To check'], ['reviewed', 'Checked'], ['marked', 'Auto-marked'], ['all', 'All']].map(([k, l]) => (
          <button key={k} className={`seg-tab${status === k ? ' active' : ''}`} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      <div className="field-hint" style={{ marginBottom: 12 }}>Writing tasks from the course also appear in the Correction Studio with the course name, where you correct them with criteria, comments and voice feedback.</div>
      {error && <div className="error-text">{error}</div>}
      {!list ? <div className="test-item-skeleton" style={{ height: 200 }} /> : list.length === 0 ? (
        <div className="card empty-state"><div className="empty-state-title">Nothing here</div><div className="empty-state-sub">{status === 'submitted' ? 'All caught up — no answers are waiting.' : 'No submissions yet.'}</div></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{list.map(s => <Submission key={s.id} s={s} course={course} reload={load} />)}</div>
      )}
    </div>
  );
}

