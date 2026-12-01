import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Check, RotateCcw, PenSquare, Users, Target, BookOpen, Clock } from 'lucide-react';
import { api } from '../../../api/client';
import { fmtDuration } from '../../../context/StudyTimerContext';
import { fmtBand } from '../../../utils/criteria';

const fmt = d => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const STATUS = { submitted: ['pending', 'To check'], marked: ['reviewed', 'Auto-marked'], reviewed: ['reviewed', 'Checked'], draft: ['neutral', 'Draft'] };

function StudentDetail({ course, studentId, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.adminCourseStudent(course.id, studentId).then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, [studentId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function reset(a) {
    if (!confirm(`Reset ${d.student.name}'s attempts on “${a.exercise_title}”? All versions and corrections for it are deleted and the student can start again.`)) return;
    await api.adminResetAttempts(a.exercise_id, studentId);
    load(); onChanged();
  }

  // Latest attempt per exercise (rows arrive newest first).
  const latest = d ? Object.values(d.attempts.reduce((acc, a) => { if (!acc[a.exercise_id]) acc[a.exercise_id] = { ...a, versions: 0 }; acc[a.exercise_id].versions += a.status === 'draft' ? 0 : 1; return acc; }, {})) : [];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: 820 }}>
        <div className="modal-panel-head" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{d ? d.student.name : 'Student'}</h3>
          <button className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        {error && <div className="error-text">{error}</div>}
        {!d ? <div className="test-item-skeleton" style={{ height: 240 }} /> : (
          <>
            <h3 style={{ fontSize: 14 }}>Exercises</h3>
            {latest.length === 0 ? <div className="card-sub">No exercises attempted yet.</div> : (
              <div className="cadm-table-wrap"><table className="cadm-table">
                <thead><tr><th>Exercise</th><th>Status</th><th>Score</th><th>Updated</th><th /></tr></thead>
                <tbody>{latest.map(a => {
                  const [cls, label] = a.type === 'writing'
                    ? (a.review_status === 'published' ? ['reviewed', `Corrected · ${fmtBand(a.overall_band)}`] : a.status === 'draft' ? STATUS.draft : ['pending', 'Waiting for correction'])
                    : (STATUS[a.status] || STATUS.draft);
                  return (
                    <tr key={a.exercise_id}>
                      <td><b>{a.exercise_title}</b><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.type}{a.versions > 1 ? ` · ${a.versions} versions` : ''}</div></td>
                      <td><span className={`badge ${cls}`}>{label}</span></td>
                      <td>{a.max_score ? `${a.score}/${a.max_score}` : '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmt(a.submitted_at || a.updated_at)}</td>
                      <td><div className="row-actions">
                        {a.writing_attempt_id && <Link className="cadm-mini" to={`/admin/studio/${a.writing_attempt_id}`} title="Open in the Correction Studio"><PenSquare size={13} /></Link>}
                        <button className="cadm-mini danger" title="Reset attempts" onClick={() => reset(a)}><RotateCcw size={13} /></button>
                      </div></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
            <h3 style={{ fontSize: 14, marginTop: 18 }}>Lessons</h3>
            <div className="cadm-table-wrap"><table className="cadm-table">
              <thead><tr><th>Lesson</th><th>Done</th><th>Time</th><th>Last opened</th></tr></thead>
              <tbody>{d.lessons.map(l => (
                <tr key={l.id}>
                  <td><span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{l.module_label || l.module_title}</span><div>{l.title}</div></td>
                  <td>{l.completed_at ? <Check size={16} style={{ color: 'var(--ok)' }} /> : ''}</td>
                  <td>{l.seconds ? fmtDuration(l.seconds) : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmt(l.last_viewed_at)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </>
        )}
      </div>
    </div>
  );
}

export default function ProgressTab({ course }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.adminCourseProgress(course.id).then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, [course.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="error-text">{error}</div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 240 }} />;
  const active = d.students.filter(s => s.active);
  const finished = d.students.filter(s => d.total_lessons && s.completed >= d.total_lessons).length;
  const totalTime = d.students.reduce((a, s) => a + s.seconds, 0);

  return (
    <div>
      <div className="course-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 16 }}>
        <div className="course-stat"><div className="course-stat-value">{active.length}</div><div className="course-stat-label"><Users size={11} /> Students with access</div></div>
        <div className="course-stat"><div className="course-stat-value">{d.completion_rate}%</div><div className="course-stat-label"><Target size={11} /> Average completion</div></div>
        <div className="course-stat"><div className="course-stat-value">{finished}</div><div className="course-stat-label"><BookOpen size={11} /> Finished the course</div></div>
        <div className="course-stat"><div className="course-stat-value">{fmtDuration(totalTime)}</div><div className="course-stat-label"><Clock size={11} /> Total study time</div></div>
      </div>
      {d.students.length === 0 ? (
        <div className="card empty-state"><div className="empty-state-title">No students yet</div><div className="empty-state-sub">Grant access in the Access tab.</div></div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <div className="cadm-table-wrap"><table className="cadm-table">
            <thead><tr><th>Student</th><th style={{ minWidth: 160 }}>Lessons</th><th>Exercises</th><th>Accuracy</th><th>To check</th><th>Time</th><th>Last active</th></tr></thead>
            <tbody>{d.students.map(s => (
              <tr key={s.id} onClick={() => setOpen(s.id)} style={{ cursor: 'pointer', opacity: s.active ? 1 : 0.6 }}>
                <td><b>{s.name}</b>{!s.active && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>no access now</div>}
                  {s.last_lesson_title && <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>at: {s.last_lesson_title}</div>}</td>
                <td>
                  <div className="course-progress"><div className="course-progress-bar"><span style={{ width: `${s.percent}%` }} /></div><span className="course-progress-num">{s.completed}/{d.total_lessons}</span></div>
                </td>
                <td>{s.exercises_done}/{d.total_exercises}</td>
                <td>{s.accuracy != null ? `${s.accuracy}%` : '—'}</td>
                <td>{s.awaiting ? <span className="badge pending">{s.awaiting}</span> : '—'}</td>
                <td>{fmtDuration(s.seconds)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{fmt(s.last_active)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
      {open && <StudentDetail course={course} studentId={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}
