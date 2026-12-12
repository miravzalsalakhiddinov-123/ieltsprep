import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Bookmark, Check, CheckCircle2, Circle, Clock, ListChecks, Maximize2, Minimize2,
  PanelLeft, StickyNote, Timer, Pause, Play, Eye, Cloud, Loader2, Lock, Sparkles
} from 'lucide-react';
import { useTrial } from '../context/TrialContext';
import { api } from '../api/client';
import Blocks from '../components/course/Blocks';
import CourseExercise from '../components/course/CourseExercise';
import { useStudyTimer, fmtClock, fmtDuration, MODES } from '../context/StudyTimerContext';

const HEARTBEAT_MS = 60000;
const IDLE_MS = 3 * 60000;

// Counts only time when the tab is visible and the student did something recently.
function useActiveTime(enabled, onFlush) {
  const acc = useRef(0);
  const last = useRef(Date.now());
  const lastActivity = useRef(Date.now());
  const flushRef = useRef(onFlush);
  flushRef.current = onFlush;

  useEffect(() => {
    if (!enabled) return undefined;
    acc.current = 0; last.current = Date.now(); lastActivity.current = Date.now();
    const bump = () => { lastActivity.current = Date.now(); };
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === 'visible' && now - lastActivity.current < IDLE_MS) acc.current += now - last.current;
      last.current = now;
    };
    const flush = () => {
      tick();
      const secs = Math.floor(acc.current / 1000);
      if (secs >= 5) { acc.current -= secs * 1000; flushRef.current(secs); }
    };
    const events = ['mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(e => window.addEventListener(e, bump, { passive: true }));
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); else { last.current = Date.now(); bump(); } };
    document.addEventListener('visibilitychange', onVis);
    const t1 = setInterval(tick, 5000);
    const t2 = setInterval(flush, HEARTBEAT_MS);
    return () => {
      flush();
      events.forEach(e => window.removeEventListener(e, bump));
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t1); clearInterval(t2);
    };
  }, [enabled]);
}

function Toc({ course, lessonId, base, open, onLocked }) {
  const ref = useRef(null);
  useEffect(() => {
    const box = ref.current; const cur = box?.querySelector('.lesson-row.current');
    if (box && cur) box.scrollTop = Math.max(0, cur.offsetTop - box.clientHeight / 3);
  }, [lessonId, !!course]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!course) return <aside className="lesson-toc"><div className="test-item-skeleton" style={{ height: 300 }} /></aside>;
  return (
    <aside className={`lesson-toc${open ? ' open' : ''}`} ref={ref}>
      <div className="lesson-toc-head">
        <Link to={`${base}/${course.slug}`} className="course-back" style={{ marginBottom: 4 }}><ChevronLeft size={13} /> Course home</Link>
        <div className="lesson-toc-title">{course.title}</div>
        <div className="course-progress" style={{ marginTop: 8 }}>
          <div className="course-progress-bar"><span style={{ width: `${course.progress?.percent || 0}%` }} /></div>
          <span className="course-progress-num">{course.progress?.percent || 0}%</span>
        </div>
      </div>
      {course.modules.map(m => (
        <div key={m.id}>
          <div className="lesson-toc-module">{m.label || m.title}</div>
          {m.lessons.map(l => (!course.has_access && !l.free) ? (
            <button key={l.id} type="button" className="lesson-row locked" onClick={onLocked}>
              <span className="lesson-dot"><Lock size={9} strokeWidth={3} /></span>
              <span className="lesson-row-title">{l.title}</span>
            </button>
          ) : (
            <Link key={l.id} to={`${base}/${course.slug}/lessons/${l.id}`} className={`lesson-row${l.id === lessonId ? ' current' : ''}${l.published === false ? ' unpublished' : ''}`}>
              <span className={`lesson-dot${l.completed ? ' done' : l.visited ? ' visited' : ''}`}><Check size={10} strokeWidth={3} /></span>
              <span className="lesson-row-title">{l.title}</span>
              {!course.has_access && <span className="lesson-free-tag">Free</span>}
            </Link>
          ))}
        </div>
      ))}
    </aside>
  );
}

function FocusTimer() {
  const t = useStudyTimer();
  if (!t) return null;
  const inProgress = t.running || t.remainingMs < t.durationMs;
  if (!inProgress) {
    return (
      <button className="lb-btn" title="Start a Pomodoro focus block (logged as Writing)" onClick={() => { if (t.mode === 'focus') t.setSkill('writing'); t.start(); }}>
        <Timer size={15} /> <span className="hide-sm">Focus timer</span>
      </button>
    );
  }
  return (
    <span className="focus-chip" title={MODES[t.mode]}>
      <Timer size={14} /> {fmtClock(t.remainingMs)}
      <button className="cadm-mini" style={{ width: 24, height: 24, border: 0, background: 'transparent', color: 'inherit' }} onClick={() => (t.running ? t.pause() : t.start())} aria-label={t.running ? 'Pause' : 'Resume'}>
        {t.running ? <Pause size={13} /> : <Play size={13} />}
      </button>
    </span>
  );
}

export default function CourseLesson({ base = '/courses' }) {
  const { slug, lessonId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const focusEx = Number(params.get('exercise')) || null;
  const timer = useStudyTimer();
  const timerRunningRef = useRef(false);
  timerRunningRef.current = !!(timer?.running && timer.mode === 'focus');

  const [course, setCourse] = useState(null);
  const [lesson, setLesson] = useState(null);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem('course-focus') === '1'; } catch { return false; } });
  const [tocOpen, setTocOpen] = useState(false);
  const [note, setNote] = useState('');
  const [noteState, setNoteState] = useState('');
  const noteTimer = useRef(null);
  const [secs, setSecs] = useState(0);
  const trial = useTrial();
  // Free preview (no course access yet): only the first lessons open.
  const isOpen = (c, id) => !!c && (c.has_access || c.modules.some(m => (m.lessons || []).some(l => l.id === Number(id) && l.free)));
  const askUnlock = () => trial.ask({
    code: 'preview_locked', area: 'course_lessons',
    message: trial.isGuest
      ? `You’ve seen the free preview of “${course?.title || 'this course'}”. Create a free account, then request access to unlock all ${course?.total_lessons || ''} lessons — your progress is kept.`.replace('  ', ' ')
      : `The free preview of this course ends here. Request access on the course page to unlock all ${course?.total_lessons || ''} lessons.`.replace('  ', ' ')
  });

  const loadCourse = useCallback(() => api.getCourse(slug).then(setCourse).catch(() => {}), [slug]);
  const loadLesson = useCallback(async (keepScroll) => {
    const c = course && course.slug === slug ? course : await api.getCourse(slug);
    if (!isOpen(c, lessonId)) { navigate(`${base}/${slug}`, { replace: true }); return; }
    if (c !== course) setCourse(c);
    const l = await api.getCourseLesson(c.id, lessonId);
    setLesson(l);
    if (!keepScroll) { setNote(l.note || ''); setNoteState(''); setSecs(l.seconds || 0); }
  }, [slug, lessonId, course, base, navigate]);

  useEffect(() => {
    setLesson(null); setError(''); setTocOpen(false);
    loadLesson().catch(e => setError(e.message));
    if (!focusEx) window.scrollTo({ top: 0 });
  }, [slug, lessonId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { try { localStorage.setItem('course-focus', focus ? '1' : '0'); } catch { /* ignore */ } }, [focus]);

  const preview = !!course?.preview;
  const cid = course?.id;
  useActiveTime(!!lesson && !preview, useCallback(s => {
    if (!cid) return;
    setSecs(v => v + s);
    api.lessonTime(cid, lessonId, s, timerRunningRef.current).catch(() => {});
  }, [cid, lessonId]));

  const exByKey = useMemo(() => Object.fromEntries((lesson?.exercises || []).map(e => [e.key, e])), [lesson]);
  const exDone = (lesson?.exercises || []).filter(e => e.attempts?.some(a => a.status !== 'draft')).length;

  function patchOutline(fn) {
    setCourse(c => c && ({ ...c, modules: c.modules.map(m => ({ ...m, lessons: m.lessons.map(l => (l.id === lesson.id ? fn(l) : l)) })) }));
  }

  async function toggleBookmark() {
    const on = !lesson.bookmarked;
    setLesson(l => ({ ...l, bookmarked: on }));
    patchOutline(l => ({ ...l, bookmarked: on }));
    try { await api.bookmarkLesson(cid, lesson.id, on); } catch { setLesson(l => ({ ...l, bookmarked: !on })); }
  }
  async function toggleComplete() {
    const done = !lesson.completed;
    setLesson(l => ({ ...l, completed: done }));
    try {
      await api.completeLesson(cid, lesson.id, done);
      loadCourse();
    } catch { setLesson(l => ({ ...l, completed: !done })); }
  }
  async function completeAndNext() {
    if (!isOpen(course, lesson.next.id)) {
      if (!lesson.completed && !preview) await api.completeLesson(cid, lesson.id, true).catch(() => {});
      loadCourse(); setLesson(l => ({ ...l, completed: true })); askUnlock(); return;
    }
    if (!lesson.completed && !preview) await api.completeLesson(cid, lesson.id, true).catch(() => {});
    loadCourse();
    navigate(`${base}/${slug}/lessons/${lesson.next.id}`);
  }
  function changeNote(v) {
    setNote(v);
    if (preview) return;
    setNoteState('saving');
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => api.saveLessonNote(cid, lesson.id, v).then(() => setNoteState('saved')).catch(() => setNoteState('error')), 800);
  }
  useEffect(() => () => clearTimeout(noteTimer.current), []);

  if (error) {
    return (
      <div className="card">
        <div className="error-text">{error}</div>
        <Link to={`${base}/${slug}`} className="course-back" style={{ marginTop: 10 }}><ChevronLeft size={14} /> Back to the course</Link>
      </div>
    );
  }

  return (
    <div className={`lesson-shell${focus ? ' focus' : ''}`}>
      <Toc course={course} lessonId={Number(lessonId)} base={base} open={tocOpen} onLocked={askUnlock} />
      <div style={{ minWidth: 0 }}>
        <div className="lesson-bar">
          <button className="lb-btn hide-desktop" onClick={() => setTocOpen(o => !o)} aria-label="Lessons"><PanelLeft size={15} /></button>
          <div className="crumbs">
            <Link to={`${base}/${slug}`}>{course?.title || 'Course'}</Link>
            {lesson && <> · {lesson.module.label || lesson.module.title}</>}
          </div>
          {lesson && (
            <>
              {!preview && <FocusTimer />}
              <button className={`lb-btn${lesson.bookmarked ? ' on' : ''}`} onClick={toggleBookmark} title={lesson.bookmarked ? 'Remove bookmark' : 'Bookmark this lesson'} aria-pressed={lesson.bookmarked}>
                <Bookmark size={15} />
              </button>
              <a className="lb-btn no-fill" href="#notes" title="My notes"><StickyNote size={15} /></a>
              <button className={`lb-btn no-fill${focus ? ' on' : ''}`} onClick={() => setFocus(f => !f)} title={focus ? 'Show lesson list' : 'Focus mode'}>
                {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </>
          )}
        </div>

        {!lesson ? (
          <div className="lesson-paper"><div className="test-item-skeleton" style={{ height: 28, width: '60%', marginBottom: 16 }} /><div className="test-item-skeleton" style={{ height: 420 }} /></div>
        ) : (
          <>
            {preview && <div className="cadm-preview-banner"><Eye size={15} /> Preview as a student — your progress and answers aren't saved.</div>}
            {course && !course.has_access && !preview && (
              <div className="trial-hint" style={{ marginBottom: 14 }}>
                <Sparkles size={15} />
                <span><b>Free preview</b> — {course.preview_count} of {course.total_lessons} lessons are open. {trial.isGuest ? 'Create a free account and request access to unlock the whole course.' : 'Request access on the course page to unlock the rest.'}</span>
                <button className="btn sm" onClick={() => navigate(trial.isGuest ? '/signup' : `${base}/${slug}`)}>{trial.isGuest ? 'Create free account' : 'Request access'}</button>
              </div>
            )}
            <article className="lesson-paper">
              <div className="lesson-kicker">{lesson.module.label ? `${lesson.module.label} · ` : ''}Lesson {lesson.position.index} of {lesson.position.total}</div>
              <h1 className="lesson-title">{lesson.title}</h1>
              <div className="lesson-sub">
                <span>{lesson.module.title}</span>
                {lesson.minutes ? <span><Clock size={13} /> ~{lesson.minutes} min</span> : null}
                {lesson.exercises.length > 0 && <span><ListChecks size={13} /> {exDone}/{lesson.exercises.length} exercises</span>}
                {!preview && secs >= 60 && <span><Timer size={13} /> {fmtDuration(secs)} studied</span>}
                {lesson.published === false && <span className="badge locked">Hidden from students</span>}
              </div>
              <div className="lesson-body">
                <Blocks
                  blocks={lesson.blocks}
                  courseId={cid}
                  deckTitle={course?.title}
                  renderExercise={ref => {
                    const ex = exByKey[ref];
                    if (!ex) return null;
                    return <CourseExercise key={ex.id} ex={ex} courseId={cid} preview={preview} highlight={focusEx === ex.id} onChanged={() => loadLesson(true).then(loadCourse)} />;
                  }}
                />
              </div>
              <div className={`lesson-complete${lesson.completed ? ' done' : ''}`}>
                <div className="lesson-complete-text">
                  {lesson.completed ? <><CheckCircle2 size={18} style={{ color: 'var(--ok)' }} /> Lesson completed</> : <><Circle size={18} style={{ color: 'var(--text-muted)' }} /> Finished reading? Mark the lesson as done.</>}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn secondary sm" onClick={toggleComplete} disabled={preview}>{lesson.completed ? 'Mark as not done' : <><Check size={14} strokeWidth={2.4} /> Mark as done</>}</button>
                  {lesson.next && <button className="btn sm" onClick={completeAndNext}>{lesson.completed ? 'Next lesson' : 'Done — next lesson'} <ChevronRight size={14} strokeWidth={2.4} /></button>}
                </div>
              </div>
            </article>

            <nav className="lesson-nav">
              {lesson.prev && <Link className="prev" to={`${base}/${slug}/lessons/${lesson.prev.id}`}><small><ChevronLeft size={12} /> Previous</small><b>{lesson.prev.title}</b></Link>}
              {lesson.next && (isOpen(course, lesson.next.id)
                ? <Link className="next" to={`${base}/${slug}/lessons/${lesson.next.id}`}><small>Next <ChevronRight size={12} /></small><b>{lesson.next.title}</b></Link>
                : <a className="next" href="#unlock" onClick={e => { e.preventDefault(); askUnlock(); }}><small><Lock size={11} /> Next — full course</small><b>{lesson.next.title}</b></a>)}
            </nav>

            <div className="card compact lesson-notes" id="notes">
              <h3><StickyNote size={14} style={{ verticalAlign: -2 }} /> My notes for this lesson</h3>
              <textarea className="input" value={note} onChange={e => changeNote(e.target.value)} placeholder={preview ? 'Notes are personal to each student.' : 'Write anything you want to remember — only you can see it.'} disabled={preview} />
              <div className="lesson-notes-foot">
                <span>Private to you</span>
                <span>{noteState === 'saving' ? <><Loader2 size={11} className="spin" /> Saving…</> : noteState === 'saved' ? <><Cloud size={11} /> Saved</> : noteState === 'error' ? 'Not saved' : ''}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
