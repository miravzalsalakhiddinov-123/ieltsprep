import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronDown, Check, Lock, PlayCircle, Search, Bookmark, StickyNote, Clock, ListChecks, BookOpen,
  Hourglass, Target, PenLine, Eye, CalendarClock, Sparkles
} from 'lucide-react';
import { useTrial } from '../context/TrialContext';
import { api } from '../api/client';
import { fmtDuration } from '../context/StudyTimerContext';
import { fmtBand } from '../utils/criteria';
import { ProgressBar, RequestAccess } from './Courses';

// One number per module: the part number from its label ("Часть III" → "III"),
// or a book icon for unnumbered modules like the preface.
function ModuleBadge({ m, done }) {
  const num = String(m.label || '').match(/\b([IVXLC]+|\d+)\b/)?.[1]; // "Часть III", "III QISM", "Part 3"
  return (
    <span className={`module-num${done ? ' done' : ''}${num && num.length > 2 ? ' wide' : ''}`} title={m.label || undefined}>
      {done ? <Check size={16} strokeWidth={2.8} /> : num ? num.toUpperCase() : <BookOpen size={15} strokeWidth={2.2} />}
    </span>
  );
}

function Highlight({ text, q }) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

function CourseSearch({ course, base }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const t = useRef(null);
  useEffect(() => {
    clearTimeout(t.current);
    if (q.trim().length < 2) { setHits(null); return undefined; }
    t.current = setTimeout(() => api.courseSearch(course.id, q.trim()).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t.current);
  }, [q, course.id]);
  return (
    <div className="card compact">
      <div className="course-search">
        <Search size={15} />
        <input className="input" placeholder="Search this course…" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {hits && (
        <div className="search-results">
          {hits.length === 0 && <div className="card-sub" style={{ margin: '6px 2px 0' }}>Nothing found for “{q}”.</div>}
          {hits.map(h => (
            <Link key={h.id} className="search-hit" to={`${base}/${course.slug}/lessons/${h.id}?q=${encodeURIComponent(q.trim())}`}>
              <div className="search-hit-module">{h.module_label ? `${h.module_label} · ` : ''}{h.module_title}</div>
              <div className="search-hit-title">{h.title}</div>
              <div className="search-hit-snippet"><Highlight text={h.snippet} q={q.trim()} /></div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Module({ m, idx, slug, base, currentId, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const done = m.lessons.filter(l => l.completed).length;
  const all = m.lessons.length;
  return (
    <div className="module">
      <button className="module-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <ModuleBadge m={m} done={all > 0 && done === all} />
        <span className="module-title-wrap">
          {m.published === false && <span className="module-label">Hidden</span>}
          <div className="module-title">{m.title}</div>
        </span>
        <span className="module-count">{done}/{all}</span>
        <ChevronDown size={17} className={open ? 'dropdown-chevron open' : 'dropdown-chevron'} />
      </button>
      {open && (
        <div className="module-lessons">
          {m.lessons.map(l => (
            <Link key={l.id} to={`${base}/${slug}/lessons/${l.id}`} className={`lesson-row${l.id === currentId ? ' current' : ''}${l.published === false ? ' unpublished' : ''}`}>
              <span className={`lesson-dot${l.completed ? ' done' : l.visited ? ' visited' : ''}`}><Check size={12} strokeWidth={3} /></span>
              <span className="lesson-row-title">{l.title}</span>
              <span className="lesson-row-meta">
                {l.bookmarked && <Bookmark size={12} fill="currentColor" style={{ color: 'var(--accent)' }} />}
                {l.exercises > 0 && <span className={l.exercises_done >= l.exercises ? 'ex-done' : ''}><ListChecks size={12} /> {l.exercises_done}/{l.exercises}</span>}
                {l.minutes ? <span><Clock size={12} /> {l.minutes} min</span> : null}
              </span>
            </Link>
          ))}
          {m.lessons.length === 0 && <div className="card-sub" style={{ padding: '8px 12px', margin: 0 }}>No lessons yet.</div>}
        </div>
      )}
    </div>
  );
}

function ComingSoon({ course }) {
  return (
    <div className="course-layout">
      <div className="locked-list">
        {course.modules.length === 0 && <div className="card-sub" style={{ margin: 0 }}>The lessons will appear here when the course opens.</div>}
        {course.modules.map((m, i) => (
          <div className="module" key={m.id}>
            <div className="module-head">
              <ModuleBadge m={m} />
              <span className="module-title-wrap">
                <div className="module-title">{m.title}</div>
              </span>
              <Lock size={15} style={{ color: 'var(--text-muted)' }} />
            </div>
          </div>
        ))}
      </div>
      <div className="card locked-panel">
        <div className="locked-panel-icon"><Sparkles size={24} strokeWidth={2.2} /></div>
        <h3 style={{ marginBottom: 6 }}>Coming soon</h3>
        <p className="card-sub" style={{ margin: 0 }}>This course isn't open yet. Your teacher is preparing it — check back soon.</p>
      </div>
    </div>
  );
}

function LockedCourse({ course, reload, base }) {
  const navigate = useNavigate();
  const trial = useTrial();
  const freeN = course.preview_count || 0;
  const firstFree = course.modules.flatMap(m => m.lessons || []).find(l => l.free);
  const lastSeen = course.modules.flatMap(m => m.lessons || []).filter(l => l.free && l.visited).pop();
  const ask = () => trial.ask({
    code: 'preview_locked', area: 'course_lessons',
    message: course.guest
      ? `The first ${freeN} lesson${freeN > 1 ? 's are' : ' is'} free. Create a free account, then request access to unlock all ${course.total_lessons} lessons — your progress is kept.`
      : `The first ${freeN} lesson${freeN > 1 ? 's are' : ' is'} free. Request access to unlock all ${course.total_lessons} lessons.`
  });
  return (
    <div className="course-layout">
      <div className="locked-list">
        {course.modules.map((m) => (
          <div className="module" key={m.id}>
            <div className="module-head">
              <ModuleBadge m={m} />
              <span className="module-title-wrap">
                <div className="module-title">{m.title}</div>
              </span>
              <span className="module-count">{m.lesson_count} lessons</span>
              {!(m.lessons || []).some(l => l.free) && <Lock size={15} style={{ color: 'var(--text-muted)' }} />}
            </div>
            {(m.lessons || []).some(l => l.free) && (
              <div className="module-lessons">
                {m.lessons.map(l => l.free ? (
                  <Link key={l.id} to={`${base}/${course.slug}/lessons/${l.id}`} className="lesson-row">
                    <span className={`lesson-dot${l.completed ? ' done' : l.visited ? ' visited' : ''}`}><Check size={10} strokeWidth={3} /></span>
                    <span className="lesson-row-title">{l.title}</span>
                    <span className="lesson-free-tag">Free</span>
                    {l.minutes ? <span className="lesson-row-meta"><Clock size={11} /> {l.minutes} min</span> : null}
                  </Link>
                ) : (
                  <button key={l.id} type="button" className="lesson-row locked" onClick={ask}>
                    <span className="lesson-dot"><Lock size={9} strokeWidth={3} /></span>
                    <span className="lesson-row-title">{l.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="card locked-panel">
        {freeN > 0 && !course.expired ? (
          <>
            <div className="locked-panel-icon"><PlayCircle size={24} strokeWidth={2.2} /></div>
            <h3 style={{ marginBottom: 6 }}>Start with {freeN} free lesson{freeN > 1 ? 's' : ''}</h3>
            <p className="card-sub" style={{ margin: '0 0 14px' }}>
              Try the course before you commit. {course.guest
                ? 'Create a free account to request access to all ' + course.total_lessons + ' lessons — what you do now is kept.'
                : 'When you’re ready, request access to unlock all ' + course.total_lessons + ' lessons.'}
            </p>
            {firstFree && (
              <button className="btn block" style={{ marginBottom: 12 }} onClick={() => navigate(`${base}/${course.slug}/lessons/${(lastSeen || firstFree).id}`)}>
                <PlayCircle size={15} /> {lastSeen ? 'Continue free preview' : 'Start free lesson'}
              </button>
            )}
          </>
        ) : (
          <>
            <div className="locked-panel-icon"><Lock size={24} strokeWidth={2.2} /></div>
            <h3 style={{ marginBottom: 6 }}>{course.expired ? 'Your access has ended' : 'This course is locked'}</h3>
          </>
        )}
        <p className="card-sub" style={{ margin: '0 0 14px' }}>
          {course.request?.status === 'pending'
            ? 'Your request has been sent. You’ll get a message as soon as your teacher approves it.'
            : course.guest ? '' : 'Lessons open once your teacher approves your access.'}
        </p>
        {course.request?.status === 'pending'
          ? <span className="badge pending"><Hourglass size={11} strokeWidth={2.4} /> Waiting for approval</span>
          : (
            <>
              {course.request?.status === 'declined' && <p className="card-sub" style={{ margin: '0 0 10px' }}>Your last request wasn't approved{course.request.admin_note ? `: ${course.request.admin_note}` : '.'}</p>}
              <RequestAccess course={course} onDone={reload} />
            </>
          )}
      </div>
    </div>
  );
}

export default function CourseHome({ base = '/courses', backTo = '/courses', backLabel = 'All courses' }) {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState(null);
  const [stats, setStats] = useState(null);
  const [bookmarks, setBookmarks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [error, setError] = useState('');

  const load = () => api.getCourse(slug).then(c => {
    setCourse(c);
    if (c.has_access) {
      api.courseStats(c.id).then(setStats).catch(() => {});
      api.courseBookmarks(c.id).then(setBookmarks).catch(() => {});
      api.courseNotes(c.id).then(setNotes).catch(() => {});
    }
  }).catch(e => setError(e.message));
  useEffect(() => { load(); }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const firstLesson = useMemo(() => course?.modules?.flatMap(m => m.lessons || [])[0], [course]);
  const nextUp = useMemo(() => course?.modules?.flatMap(m => m.lessons || []).find(l => !l.completed), [course]);
  const currentModule = useMemo(() => {
    if (!course?.has_access) return -1;
    const id = course.last_lesson_id || nextUp?.id;
    return course.modules.findIndex(m => m.lessons.some(l => l.id === id));
  }, [course, nextUp]);

  if (error) return <div className="card"><div className="error-text">{error}</div><Link to={backTo} className="course-back" style={{ marginTop: 10 }}><ChevronLeft size={14} /> {backLabel}</Link></div>;
  if (!course) return <div><div className="test-item-skeleton" style={{ height: 130, marginBottom: 16 }} /><div className="test-item-skeleton" style={{ height: 380 }} /></div>;

  const resumeId = course.last_lesson_id || nextUp?.id || firstLesson?.id;

  return (
    <div>
      <div className="course-hero">
        <div style={{ minWidth: 0 }}>
          <Link to={backTo} className="course-back"><ChevronLeft size={14} /> {backLabel}</Link>
          <h1 className="course-hero-title">{course.title}</h1>
          <div className="course-hero-sub">{[course.subtitle, course.author].filter(Boolean).join(' · ')}</div>
          {course.has_access && <ProgressBar percent={course.progress.percent} />}
        </div>
        <div className="course-hero-actions">
          {course.preview && <span className="badge accent"><Eye size={11} strokeWidth={2.4} /> Staff preview</span>}
          {course.coming_soon && <span className="badge accent"><Sparkles size={11} strokeWidth={2.4} /> Coming soon</span>}
          {course.has_access && course.expires_at && <span className="badge neutral"><CalendarClock size={11} strokeWidth={2.4} /> Access until {new Date(course.expires_at).toLocaleDateString()}</span>}
          {course.has_access && resumeId && (
            <button className="btn" onClick={() => navigate(`${base}/${course.slug}/lessons/${resumeId}`)}>
              <PlayCircle size={16} strokeWidth={2.2} /> {course.last_lesson_id ? 'Continue where you left off' : course.progress.completed ? 'Continue' : 'Start the course'}
            </button>
          )}
        </div>
      </div>

      {course.description && !course.has_access && <p className="card-sub" style={{ margin: '0 0 16px', fontSize: 14 }}>{course.description}</p>}

      {course.coming_soon && !course.has_access ? <ComingSoon course={course} /> : !course.has_access ? <LockedCourse course={course} reload={load} base={base} /> : (
        <div className="course-layout">
          <div>
            {course.modules.map((m, i) => (
              <Module key={m.id} m={m} idx={i} slug={course.slug} base={base} currentId={course.last_lesson_id} defaultOpen={i === currentModule || (currentModule < 0 && i === 0)} />
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <CourseSearch course={course} base={base} />
            <div className="card compact">
              <h3>Your progress</h3>
              <div className="course-stats">
                <div className="course-stat"><div className="course-stat-value">{course.progress.completed}/{course.progress.total}</div><div className="course-stat-label"><BookOpen size={11} /> Lessons done</div></div>
                <div className="course-stat"><div className="course-stat-value">{fmtDuration(course.progress.seconds)}</div><div className="course-stat-label"><Clock size={11} /> Study time</div></div>
                <div className="course-stat"><div className="course-stat-value">{stats ? `${stats.exercises.attempted}/${stats.exercises.total}` : '—'}</div><div className="course-stat-label"><ListChecks size={11} /> Exercises done</div></div>
                <div className="course-stat"><div className="course-stat-value">{stats?.exercises.accuracy != null ? `${stats.exercises.accuracy}%` : '—'}</div><div className="course-stat-label"><Target size={11} /> Accuracy</div></div>
                <div className="course-stat"><div className="course-stat-value">{stats ? `${stats.writing.corrected}/${stats.writing.submitted}` : '—'}</div><div className="course-stat-label"><PenLine size={11} /> Essays corrected</div></div>
                <div className="course-stat"><div className="course-stat-value">{stats?.writing.latest_band != null ? fmtBand(stats.writing.latest_band) : '—'}</div><div className="course-stat-label"><PenLine size={11} /> Latest band</div></div>
              </div>
              {stats?.week?.length > 0 && (
                <div className="card-sub" style={{ margin: '10px 0 0' }}>This week: {fmtDuration(stats.week.reduce((a, d) => a + d.seconds, 0))} in this course.</div>
              )}
            </div>
            <div className="card compact">
              <h3><Bookmark size={14} style={{ verticalAlign: -2 }} /> Bookmarks</h3>
              {bookmarks.length === 0 ? <div className="card-sub" style={{ margin: 0 }}>Bookmark lessons to find them quickly.</div> : (
                <div className="side-list">
                  {bookmarks.map(b => <Link key={b.lesson_id} to={`${base}/${course.slug}/lessons/${b.lesson_id}`}>{b.title}<small>{b.module_title}</small></Link>)}
                </div>
              )}
            </div>
            <div className="card compact">
              <h3><StickyNote size={14} style={{ verticalAlign: -2 }} /> My notes</h3>
              {notes.length === 0 ? <div className="card-sub" style={{ margin: 0 }}>Notes you write in lessons appear here.</div> : (
                <div className="side-list">
                  {notes.map(n => (
                    <Link key={n.lesson_id} to={`${base}/${course.slug}/lessons/${n.lesson_id}#notes`}>
                      {n.title}<div className="side-note-body">{n.body}</div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

