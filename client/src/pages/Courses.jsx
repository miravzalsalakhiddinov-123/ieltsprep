import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Library, Lock, BookOpen, Layers, ListChecks, Hourglass, ArrowRight, Send, CalendarClock, PlayCircle, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

const LANG = { ru: 'Русский', uz: 'O‘zbekcha', en: 'English' };

export function ProgressBar({ percent }) {
  return (
    <div className="course-progress">
      <div className="course-progress-bar"><span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></div>
      <span className="course-progress-num">{percent}%</span>
    </div>
  );
}

export function RequestAccess({ course, onDone, compact }) {
  const { isGuest } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(e) {
    e?.stopPropagation();
    setBusy(true); setError('');
    try { await api.requestCourse(course.slug || course.id, message); onDone?.(); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  if (isGuest) {
    return <button className={`btn${compact ? ' sm' : ''}`} onClick={e => { e.stopPropagation(); navigate('/signup'); }}><Sparkles size={14} strokeWidth={2.2} /> Sign up to unlock</button>;
  }
  if (!open) {
    return <button className={`btn${compact ? ' sm' : ''}`} onClick={e => { e.stopPropagation(); setOpen(true); }}><Send size={14} strokeWidth={2.2} /> Request access</button>;
  }
  return (
    <div onClick={e => e.stopPropagation()} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <textarea className="input" rows={2} placeholder="Optional message for your teacher" value={message} onChange={e => setMessage(e.target.value)} />
      {error && <div className="error-text">{error}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn secondary sm" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn sm" onClick={send} disabled={busy}><Send size={13} strokeWidth={2.2} /> Send request</button>
      </div>
    </div>
  );
}

function CourseCard({ c, reload }) {
  const navigate = useNavigate();
  const percent = c.lesson_count ? Math.round((c.completed_count / c.lesson_count) * 100) : 0;
  const open = () => navigate(`/courses/${c.slug}`);
  return (
    <div className={`course-card clickable${c.coming_soon ? ' soon' : ''}`} onClick={open} role="link" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') open(); }}>
      <div className="course-cover">
        <div className="course-cover-kicker">{c.subtitle || 'Course'}{LANG[c.language] && <span className="course-lang">{LANG[c.language]}</span>}</div>
        {c.coming_soon && <span className="course-soon-ribbon"><Sparkles size={12} strokeWidth={2.4} /> Coming soon</span>}
        <div className="course-cover-icon">{c.coming_soon ? <Sparkles size={19} strokeWidth={2.2} /> : c.has_access ? <BookOpen size={20} strokeWidth={2.2} /> : <Lock size={19} strokeWidth={2.2} />}</div>
      </div>
      <div>
        <div className="course-card-title">{c.title}</div>
        {c.author && <div className="course-card-sub">{c.author}</div>}
      </div>
      {c.description && <div className="course-card-desc">{c.description}</div>}
      {!c.coming_soon && <div className="course-meta">
        <span><Layers size={13} /> {c.module_count} modules</span>
        <span><BookOpen size={13} /> {c.lesson_count} lessons</span>
        <span><ListChecks size={13} /> {c.exercise_count} exercises</span>
        {c.has_access && c.expires_at && <span><CalendarClock size={13} /> until {new Date(c.expires_at).toLocaleDateString()}</span>}
      </div>}
      <div className="course-card-foot">
        {c.coming_soon ? (
          <span className="badge accent"><Sparkles size={11} strokeWidth={2.4} /> Coming soon — not open yet</span>
        ) : c.has_access ? (
          <>
            <ProgressBar percent={percent} />
            <button className="btn sm" onClick={e => { e.stopPropagation(); navigate(c.last_lesson_id ? `/courses/${c.slug}/lessons/${c.last_lesson_id}` : `/courses/${c.slug}`); }}>
              {c.last_lesson_id ? <><PlayCircle size={14} strokeWidth={2.2} /> Continue</> : <>Open <ArrowRight size={14} strokeWidth={2.2} /></>}
            </button>
          </>
        ) : c.request_status === 'pending' ? (
          <span className="badge pending"><Hourglass size={11} strokeWidth={2.4} /> Request sent — waiting for approval</span>
        ) : c.preview_lessons > 0 && !c.revoked_at && !c.expires_at ? (
          <>
            <span className="badge accent"><PlayCircle size={11} strokeWidth={2.4} /> First {c.preview_lessons} lesson{c.preview_lessons > 1 ? 's' : ''} free</span>
            <button className="btn sm" onClick={e => { e.stopPropagation(); open(); }}>Try free <ArrowRight size={14} strokeWidth={2.2} /></button>
          </>
        ) : (
          <>
            <span className="badge locked"><Lock size={11} strokeWidth={2.4} /> {c.revoked_at || c.expires_at ? 'Access ended' : c.request_status === 'declined' ? 'Request declined' : 'Locked'}</span>
            <RequestAccess course={c} onDone={reload} compact />
          </>
        )}
      </div>
    </div>
  );
}

export default function Courses() {
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.listCourses().then(setCourses).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Courses</div>
          <div className="section-head-sub">Structured courses with lessons, exercises and writing tasks your teacher corrects.</div>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {!courses ? (
        <div className="course-grid">{[0, 1].map(i => <div key={i} className="test-item-skeleton" style={{ height: 300 }} />)}</div>
      ) : courses.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-icon"><Library /></div>
          <div className="empty-state-title">No courses yet</div>
          <div className="empty-state-sub">New courses will appear here as soon as they're published.</div>
        </div>
      ) : (
        <div className="course-grid">{courses.map(c => <CourseCard key={c.id} c={c} reload={load} />)}</div>
      )}
    </div>
  );
}
