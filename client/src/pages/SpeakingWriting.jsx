import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  PenLine, Mic, ArrowLeft, CalendarClock, CalendarPlus, Hourglass, CheckCircle2, XCircle, Clock, Inbox,
  MessageSquareText, Volume2, ChevronDown, FileText, Plus, Loader2, Ban, ArrowRight, Dumbbell, BookOpenCheck, Users, AudioLines, BarChart3
} from 'lucide-react';
import { SimulationList } from './SpeakingSimulation';
import SpeakingPractice from '../components/speaking/SpeakingPractice';
import SamplesList from '../components/speaking/SamplesList';
import { Task1ModelList } from './Task1Models';
import { TestList } from './Practice';
import SkillPicker from '../components/SkillPicker';
import { api } from '../api/client';
import CorrectedText, { AnnotationList } from '../components/CorrectedText';
import CriteriaScores from '../components/CriteriaScores';
import VoicePlayer from '../components/VoicePlayer';
import { WRITING_CRITERIA, SPEAKING_CRITERIA, fmtBand } from '../utils/criteria';

const fmtDate = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDateTime = d => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function writingItems(criteria, task) {
  return WRITING_CRITERIA.map(c => ({ short: c.short[task], label: c.label[task], value: criteria?.[c.key] }));
}

// ======================= Writing =======================

function WritingDetail({ attemptId, onBack, onOpen }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [task, setTask] = useState(null);
  const [active, setActive] = useState(null);
  const [promptOpen, setPromptOpen] = useState(false);

  useEffect(() => {
    api.myWritingReview(attemptId).then(d => {
      setData(d);
      setTask(d.texts.task1 != null ? 'task1' : 'task2');
    }).catch(err => setError(err.message || 'Could not load this essay.'));
  }, [attemptId]);

  if (error) return <div className="card"><p style={{ margin: 0 }}>{error}</p></div>;
  if (!data) return <div className="page-loading"><div className="test-item-skeleton lg" /><div className="test-item-skeleton block" /></div>;

  const r = data.review;
  const tasks = ['task1', 'task2'].filter(t => data.texts[t] != null);
  const text = data.texts[task] || '';
  const anns = r?.tasks?.[task]?.annotations || [];

  return (
    <div>
      <button type="button" className="back-link" onClick={onBack}><ArrowLeft size={14} strokeWidth={2.2} /> All essays</button>
      <div className="section-head">
        <div>
          <div className="section-head-title">{data.test_title || 'Writing'}</div>
          <div className="section-head-sub">{data.course ? `${data.course.title} · ` : ''}Submitted {fmtDate(data.finished_at)}{r ? ` · corrected ${fmtDate(r.published_at)}` : ''}</div>
          {(data.course || data.versions?.length > 1) && (
            <div className="studio-versions">
              {data.course && <button type="button" className="btn secondary sm" onClick={() => navigate(`/courses/${data.course.slug}/lessons/${data.course.lesson_id}?exercise=${data.course.exercise_id}`)}>Open in the course</button>}
              {data.versions?.length > 1 && data.versions.map(v => (
                <button key={v.id} type="button" className={`cadm-pill ${v.id === data.attempt_id ? 'on' : 'off'}`} onClick={() => onOpen?.(v.id)}>
                  v{v.version}{v.overall_band != null ? ` · ${fmtBand(v.overall_band)}` : ''}
                </button>
              ))}
            </div>
          )}
        </div>
        {r && (
          <div className="band-badge-lg">
            <span>Overall</span>
            <strong>{fmtBand(r.overall_band)}</strong>
          </div>
        )}
      </div>

      {!r && (
        <div className="card notice-card" style={{ marginBottom: 16 }}>
          <Hourglass size={16} strokeWidth={2} className="notice-card-icon" />
          <div>Your teacher hasn't corrected this essay yet. You'll get an inbox message as soon as it's ready.</div>
        </div>
      )}

      {r?.has_audio && (
        <div className="card" style={{ marginBottom: 16 }}>
          <VoicePlayer src={`/api/writing/reviews/${data.attempt_id}/audio`} label="Voice feedback from your teacher" />
        </div>
      )}

      {r?.general_comment && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 className="icon-text" style={{ gap: 8 }}><MessageSquareText size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> Teacher's comment</h3>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{r.general_comment}</p>
        </div>
      )}

      {tasks.length > 1 && (
        <div className="seg-tabs halves" style={{ marginBottom: 14 }}>
          {tasks.map(t => (
            <button key={t} className={'seg-tab' + (task === t ? ' active' : '')} onClick={() => { setTask(t); setActive(null); }}>
              {t === 'task1' ? 'Task 1' : 'Task 2'}
              {r && <span className="seg-tab-band">{fmtBand(r[`${t}_band`])}</span>}
            </button>
          ))}
        </div>
      )}

      {r && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3>{task === 'task1' ? 'Task 1' : 'Task 2'} scores</h3>
          <CriteriaScores items={writingItems(r.tasks?.[task]?.criteria, task)} overall={r[`${task}_band`]} overallLabel="Task band" />
        </div>
      )}

      {data.prompts[task] && (
        <div className="card" style={{ marginBottom: 16 }}>
          <button type="button" className="dropdown-toggle" onClick={() => setPromptOpen(o => !o)}>
            <h3 style={{ margin: 0 }} className="icon-text"><FileText size={15} strokeWidth={2.2} style={{ color: 'var(--text-muted)' }} /> The question</h3>
            <ChevronDown size={18} strokeWidth={2.2} className={promptOpen ? 'dropdown-chevron open' : 'dropdown-chevron'} />
          </button>
          {promptOpen && (
            <>
              <p style={{ whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>{data.prompts[task]}</p>
              {task === 'task1' && data.has_task1_image && data.test_id && (
                <img className="writing-task-image" src={`/api/tests/${data.test_id}/task1-image`} alt="Task 1 visual" />
              )}
              {(data.prompt_images || []).map(src => <img key={src} className="writing-task-image" src={src} alt="Task visual" />)}
            </>
          )}
        </div>
      )}

      <div className="essay-layout">
        <div className="card essay-card">
          <div className="essay-card-head">
            <h3 style={{ margin: 0 }}>Your essay{r && anns.length ? ' — corrected' : ''}</h3>
            {r && anns.length > 0 && (
              <span className="essay-legend">
                <span><del>wrong</del> <ins>better</ins></span>
                <span><mark>comment</mark></span>
              </span>
            )}
          </div>
          <CorrectedText text={text} annotations={r ? anns : []} activeId={active} onPick={setActive} />
        </div>
        {r && (
          <div className="card essay-notes">
            <h3>Corrections & comments ({anns.length})</h3>
            <AnnotationList text={text} annotations={anns} activeId={active} onPick={setActive}
              empty="No individual corrections on this task." />
          </div>
        )}
      </div>
    </div>
  );
}

function WritingSummary({ rows }) {
  const latest = (rows || []).filter(r => r.has_review)[0];
  if (!latest) return null;
  return (
    <div className="card sw-summary">
      <div className="sw-summary-main">
        <div className="sw-summary-label">Latest writing band</div>
        <div className="sw-summary-band">{fmtBand(latest.overall_band)}</div>
        <div className="sw-summary-sub">{latest.course_title ? `${latest.course_title} · ` : ''}{latest.test_title || 'Writing'} · {fmtDate(latest.finished_at)}</div>
      </div>
      <div className="sw-summary-crit">
        {latest.criteria?.task2 && <div><div className="sw-crit-title">Task 2</div><CriteriaScores compact items={writingItems(latest.criteria.task2, 'task2')} overall={latest.task2_band} overallLabel="Band" /></div>}
        {latest.criteria?.task1 && <div><div className="sw-crit-title">Task 1</div><CriteriaScores compact items={writingItems(latest.criteria.task1, 'task1')} overall={latest.task1_band} overallLabel="Band" /></div>}
      </div>
    </div>
  );
}

function EssayFeedback({ rows, setAttempt, onWrite }) {
  return (
    <div>
      <div className="sw-list-head">
        <h3 style={{ margin: 0 }}>Your essays {rows && <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>({rows.length})</span>}</h3>
        <button className="btn secondary sm" onClick={onWrite}><Plus size={13} strokeWidth={2.4} /> Write a new essay</button>
      </div>

      {rows === null && <div className="page-loading">{[0, 1, 2].map(i => <div key={i} className="test-item-skeleton" style={{ height: 64 }} />)}</div>}
      {rows && rows.length === 0 && (
        <div className="card"><div className="empty-state">
          <div className="empty-state-icon"><PenLine size={22} strokeWidth={2} /></div>
          <div className="empty-state-title">No essays yet</div>
          <div className="empty-state-sub">Write a task in Writing → Practice — your teacher's corrections, scores and comments will appear here.</div>
        </div></div>
      )}
      <div className="sw-list">
        {(rows || []).map(r => (
          <button type="button" className="sw-item" key={r.attempt_id} onClick={() => setAttempt(r.attempt_id)}>
            <span className={`sw-item-icon${r.has_review ? ' ok' : ''}`}>{r.has_review ? <CheckCircle2 size={18} strokeWidth={2} /> : <Hourglass size={18} strokeWidth={2} />}</span>
            <span className="sw-item-main">
              <span className="sw-item-title">{r.test_title || 'Writing'}{r.course_title && <span className="badge accent" style={{ marginLeft: 8, verticalAlign: 1 }}>Course</span>}</span>
              <span className="sw-item-sub">
                {fmtDate(r.finished_at)}
                {r.task1_words != null && ` · Task 1: ${r.task1_words} words`}
                {r.task2_words != null && ` · Task 2: ${r.task2_words} words`}
              </span>
            </span>
            <span className="sw-item-right">
              {r.has_review ? (
                <>
                  {r.has_audio && <span className="badge accent"><Volume2 size={11} strokeWidth={2.4} /> Voice</span>}
                  <span className="sw-item-band">{fmtBand(r.overall_band)}</span>
                </>
              ) : <span className="badge pending">Awaiting correction</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ======================= Speaking =======================

const REQ_STATUS = {
  pending: { label: 'Waiting for confirmation', cls: 'pending', Icon: Hourglass },
  confirmed: { label: 'Confirmed', cls: 'reviewed', Icon: CheckCircle2 },
  declined: { label: 'Not available', cls: 'neutral', Icon: XCircle },
  completed: { label: 'Done', cls: 'neutral', Icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', cls: 'neutral', Icon: Ban }
};

function toLocalInput(d) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function RequestForm({ onDone }) {
  const tomorrow = new Date(Date.now() + 86400000); tomorrow.setMinutes(0, 0, 0); tomorrow.setHours(16);
  const [when, setWhen] = useState(toLocalInput(tomorrow));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await api.requestSpeaking(new Date(when).toISOString(), note.trim());
      setNote('');
      onDone();
    } catch (err) {
      setError(err.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h3 className="icon-text" style={{ gap: 8 }}><CalendarPlus size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> Request a speaking session</h3>
      <p className="card-sub">Pick a time that suits you. Your teacher confirms it or suggests another time, and you'll get an inbox message either way.</p>
      {error && <div className="error-text">{error}</div>}
      <div className="field"><label>Preferred date & time</label>
        <input className="input" type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={e => setWhen(e.target.value)} required /></div>
      <div className="field"><label>Note for your teacher <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>(optional)</span></label>
        <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. I'd like to practise Part 2 cue cards." /></div>
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
    </form>
  );
}

function SpeakingSummary({ feedback }) {
  const latest = feedback?.[0];
  if (!latest) return null;
  return (
    <div className="card sw-summary">
      <div className="sw-summary-main">
        <div className="sw-summary-label">Latest speaking band</div>
        <div className="sw-summary-band">{fmtBand(latest.overall)}</div>
        <div className="sw-summary-sub">{fmtDate(latest.session_date || latest.created_at)}</div>
      </div>
      <div className="sw-summary-crit">
        <CriteriaScores items={SPEAKING_CRITERIA.map(c => ({ short: c.short, label: c.label, value: latest[c.key] }))} />
      </div>
    </div>
  );
}

function MockInterviews({ requests, feedback, load }) {
  const [openId, setOpenId] = useState(() => feedback?.[0]?.id ?? null);

  async function cancel(r) {
    if (!confirm('Cancel this speaking request?')) return;
    await api.cancelSpeakingRequest(r.id);
    load();
  }

  const upcoming = (requests || []).filter(r => r.status === 'pending' || r.status === 'confirmed');
  const past = (requests || []).filter(r => !(r.status === 'pending' || r.status === 'confirmed')).slice(0, 6);
  const chart = useMemo(() => (feedback || []).slice().reverse().map((f, i) => ({
    name: `#${i + 1}`, value: f.overall, date: fmtDate(f.session_date || f.created_at)
  })), [feedback]);

  return (
    <div>
      <div className="grid grid-2" style={{ marginBottom: 18, alignItems: 'start' }}>
        <RequestForm onDone={load} />
        <div className="card">
          <h3 className="icon-text" style={{ gap: 8 }}><CalendarClock size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> Your sessions</h3>
          {requests === null && <div className="test-item-skeleton" />}
          {requests && upcoming.length === 0 && past.length === 0 && <div className="ct-empty">No requests yet.</div>}
          <div className="req-list">
            {[...upcoming, ...past].map(r => {
              const st = REQ_STATUS[r.status] || REQ_STATUS.pending;
              const when = r.status === 'confirmed' && r.scheduled_at ? r.scheduled_at : r.preferred_at;
              return (
                <div className={`req-item ${r.status}`} key={r.id}>
                  <div className="req-item-main">
                    <div className="req-item-when"><Clock size={13} strokeWidth={2.2} /> {fmtDateTime(when)}</div>
                    <div><span className={`badge ${st.cls}`}><st.Icon size={11} strokeWidth={2.4} /> {st.label}</span></div>
                    {r.status === 'confirmed' && r.scheduled_at && new Date(r.scheduled_at).getTime() !== new Date(r.preferred_at).getTime() && (
                      <div className="req-item-note">Moved from {fmtDateTime(r.preferred_at)}</div>
                    )}
                    {r.admin_note && <div className="req-item-note">Teacher: {r.admin_note}</div>}
                    {r.note && <div className="req-item-note muted">You: {r.note}</div>}
                  </div>
                  {(r.status === 'pending' || r.status === 'confirmed') && (
                    <button className="btn secondary sm" onClick={() => cancel(r)}>Cancel</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {chart.length >= 2 && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h3>Speaking band history</h3>
          <div style={{ height: 200 }}>
            <ResponsiveContainer>
              <LineChart data={chart} margin={{ top: 6, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--border)" tick={{ fill: 'var(--text-muted)' }} fontSize={12} tickLine={false} />
                <YAxis domain={[3, 9]} ticks={[3, 4, 5, 6, 7, 8, 9]} stroke="var(--border)" tick={{ fill: 'var(--text-muted)' }} fontSize={12} tickLine={false} axisLine={false} width={30} />
                <Tooltip labelFormatter={(_, p) => p?.[0]?.payload?.date} formatter={v => [fmtBand(v), 'Band']} cursor={{ stroke: 'var(--border)' }} />
                <Line type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--surface)' }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <h3 style={{ margin: '0 0 12px' }}>Feedback received {feedback && <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>({feedback.length})</span>}</h3>
      {feedback === null && <div className="test-item-skeleton" style={{ height: 64 }} />}
      {feedback && feedback.length === 0 && (
        <div className="card"><div className="empty-state">
          <div className="empty-state-icon"><Inbox size={22} strokeWidth={2} /></div>
          <div className="empty-state-title">No speaking feedback yet</div>
          <div className="empty-state-sub">After a session, your scores, comments and voice feedback show up here.</div>
        </div></div>
      )}
      <div className="sw-list">
        {(feedback || []).map(f => {
          const open = openId === f.id;
          return (
            <div className={`card fb-card${open ? ' open' : ''}`} key={f.id}>
              <button type="button" className="fb-head" onClick={() => setOpenId(open ? null : f.id)}>
                <span className="sw-item-icon ok"><Mic size={18} strokeWidth={2} /></span>
                <span className="sw-item-main">
                  <span className="sw-item-title">Speaking session · {fmtDate(f.session_date || f.created_at)}</span>
                  <span className="sw-item-sub">
                    {SPEAKING_CRITERIA.map(c => `${c.short} ${fmtBand(f[c.key])}`).join(' · ')}{f.reviewer_name ? ` · by ${f.reviewer_name}` : ''}
                  </span>
                </span>
                <span className="sw-item-right">
                  {f.has_audio && <span className="badge accent"><Volume2 size={11} strokeWidth={2.4} /> Voice</span>}
                  <span className="sw-item-band">{fmtBand(f.overall)}</span>
                  <ChevronDown size={18} strokeWidth={2.2} className={open ? 'dropdown-chevron open' : 'dropdown-chevron'} />
                </span>
              </button>
              {open && (
                <div className="fb-body">
                  <CriteriaScores items={SPEAKING_CRITERIA.map(c => ({ short: c.short, label: c.label, value: f[c.key] }))} overall={f.overall} />
                  <div className="crit-legend">{SPEAKING_CRITERIA.map(c => <span key={c.key}><b>{c.short}</b> {c.label}</span>)}</div>
                  {f.has_audio && (
                    <div style={{ marginTop: 14 }}><VoicePlayer src={`/api/speaking/feedback/${f.id}/audio`} /></div>
                  )}
                  {f.comments && <p className="fb-comments">{f.comments}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ======================= Page =======================

const WRITING_VIEWS = [
  { key: 'practice', label: 'Practice', Icon: Dumbbell },
  { key: 'feedback', label: 'Essay feedback', Icon: MessageSquareText },
  { key: 'samples', label: 'Samples', Icon: BookOpenCheck },
  { key: 'models', label: 'Task 1 models', Icon: BarChart3 }
];
const SPEAKING_VIEWS = [
  { key: 'practice', label: 'Practice', Icon: Dumbbell },
  { key: 'simulation', label: 'Test simulation', Icon: AudioLines },
  { key: 'mock', label: 'Mock interview', Icon: Users },
  { key: 'samples', label: 'Samples', Icon: BookOpenCheck }
];
const VIEW_SUB = {
  writing: {
    practice: 'Task 1 and Task 2 tests — your teacher corrects every essay.',
    feedback: 'Your essays with corrections, criterion scores and teacher comments.',
    samples: 'Model answers to study before you write.',
    models: 'Full Task 1 reports written by your teachers — study the chart, try it yourself, then compare.'
  },
  speaking: {
    practice: 'Random Part 1, 2 and 3 topics with an exam-style timer. Recording is optional and stays on your device.',
    simulation: 'A full recorded Speaking test, Parts 1–3, asked by your teacher’s voice. Download the recording at the end and send it to your teacher.',
    mock: 'Book a full speaking test with your teacher and get scores and voice feedback.',
    samples: 'Model answers for each part of the test.'
  }
};

function Chooser({ writingRows, speakingFeedback, onPick }) {
  const [counts, setCounts] = useState({});
  useEffect(() => {
    api.speakingPracticeParts().then(c => setCounts(x => ({ ...x, topics: (c[1] || 0) + (c[2] || 0) + (c[3] || 0) }))).catch(() => {});
    api.testsWithProgress('writing').then(r => setCounts(x => ({ ...x, tests: r.length }))).catch(() => {});
  }, []);
  const w = (writingRows || []).find(r => r.has_review);
  const sp = speakingFeedback?.[0];
  const plural = (n, word) => (n == null ? '…' : `${n} ${word}${n === 1 ? '' : 's'}`);
  const band = v => (v ? <>Latest band <b>{v}</b></> : null);
  return (
    <SkillPicker
      kicker="Speaking & Writing"
      items={[
        { key: 'speaking', label: 'Speaking', Icon: Mic, color: 'var(--accent-2)', meta: '11–14 mins • 3 parts', pills: [plural(counts.topics, 'topic')], note: band(sp ? fmtBand(sp.overall) : null), onClick: () => onPick('speaking') },
        { key: 'writing', label: 'Writing', Icon: PenLine, color: 'var(--warn)', meta: '60 mins • 2 tasks', pills: [plural(counts.tests, 'test')], note: band(w ? fmtBand(w.overall_band) : null), onClick: () => onPick('writing') }
      ]}
    />
  );
}

export default function SpeakingWriting() {
  const [params, setParams] = useSearchParams();
  const tab = ['speaking', 'writing'].includes(params.get('tab')) ? params.get('tab') : null;
  const attempt = params.get('attempt');
  const views = tab === 'speaking' ? SPEAKING_VIEWS : WRITING_VIEWS;
  // Old links (?tab=speaking from messages, ?tab=writing&attempt=) land on the feedback views.
  const view = views.some(v => v.key === params.get('view')) ? params.get('view')
    : tab === 'speaking' ? 'mock' : 'feedback';

  const [writingRows, setWritingRows] = useState(null);
  const [requests, setRequests] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const loadSpeaking = () => {
    api.mySpeakingRequests().then(setRequests).catch(() => setRequests([]));
    api.mySpeakingFeedback().then(setFeedback).catch(() => setFeedback([]));
  };
  useEffect(() => {
    api.myWriting().then(setWritingRows).catch(() => setWritingRows([]));
    loadSpeaking();
  }, []);

  const go = (t, v, extra = {}) => setParams(t ? { tab: t, ...(v ? { view: v } : {}), ...extra } : {});
  const setAttempt = id => go('writing', 'feedback', id ? { attempt: String(id) } : {});

  if (!tab) return <Chooser writingRows={writingRows} speakingFeedback={feedback} onPick={t => go(t, 'practice')} />;

  if (tab === 'writing' && attempt) {
    return <WritingDetail key={attempt} attemptId={attempt} onBack={() => setAttempt(null)} onOpen={id => setAttempt(id)} />;
  }

  return (
    <div>
      <button type="button" className="back-link" onClick={() => go(null)}><ArrowLeft size={14} strokeWidth={2.2} /> Speaking & Writing</button>
      <div className="section-head">
        <div>
          <div className="section-head-title">{tab === 'speaking' ? 'Speaking' : 'Writing'}</div>
          <div className="section-head-sub">{VIEW_SUB[tab][view]}</div>
        </div>
        <div className="seg-tabs">
          {views.map(v => (
            <button key={v.key} className={'seg-tab' + (view === v.key ? ' active' : '')} onClick={() => go(tab, v.key)}>
              <v.Icon size={15} strokeWidth={2} /> {v.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'speaking' ? <SpeakingSummary feedback={feedback} /> : <WritingSummary rows={writingRows} />}

      {tab === 'writing' && view === 'practice' && <TestList skill="writing" />}
      {tab === 'writing' && view === 'feedback' && <EssayFeedback rows={writingRows} setAttempt={setAttempt} onWrite={() => go('writing', 'practice')} />}
      {tab === 'speaking' && view === 'practice' && <SpeakingPractice />}
      {tab === 'speaking' && view === 'simulation' && <SimulationList />}
      {tab === 'speaking' && view === 'mock' && <MockInterviews key={feedback ? 'loaded' : 'loading'} requests={requests} feedback={feedback} load={loadSpeaking} />}
      {view === 'samples' && <SamplesList key={tab} skill={tab} />}
      {tab === 'writing' && view === 'models' && <Task1ModelList />}
    </div>
  );
}
