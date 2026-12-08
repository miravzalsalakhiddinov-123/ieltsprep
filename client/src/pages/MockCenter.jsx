import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Headphones, PenLine, Mic, PlayCircle, CheckCircle2, FileStack, Eye, AlertTriangle, Loader2, ArrowLeft, CalendarDays, ChevronRight, Lock, Clock, KeyRound, Send } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

const SECTION_ORDER = ['listening', 'reading', 'writing'];
const SECTION_META = {
  listening: { icon: Headphones, color: '#2e9aa6' },
  reading: { icon: BookOpen, color: 'var(--accent)' },
  writing: { icon: PenLine, color: 'var(--warn)' },
  speaking: { icon: Mic, color: '#a855f7' }
};

function orderedTests(mock) {
  const inOrder = SECTION_ORDER.map(t => mock.tests.find(x => x.type === t)).filter(Boolean);
  const rest = mock.tests.filter(t => !SECTION_ORDER.includes(t.type));
  return [...inOrder, ...rest];
}

export default function MockCenter() {
  const { isGuest } = useAuth();
  const [mocks, setMocks] = useState([]);
  const [attemptsByTest, setAttemptsByTest] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [access, setAccess] = useState({});
  const navigate = useNavigate();

  function refresh() {
    setLoading(true);
    setError(null);
    Promise.all([api.listMocks(), api.myAttempts(), api.myMockAccess().catch(() => ({}))])
      .then(([rows, all, acc]) => {
        setMocks(rows);
        setAccess(acc || {});
        const map = {};
        all.forEach(a => { if (a.test_id) map[a.test_id] = a; });
        setAttemptsByTest(map);
        setLoading(false);
      })
      .catch(err => {
        console.error('Could not load Mock Center', err);
        setError(err.message || 'Could not load your mocks. Check your connection and try again.');
        setLoading(false);
      });
  }

  useEffect(refresh, []);

  if (error) {
    return (
      <div className="main-content" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div className="auth-icon bad"><AlertTriangle size={24} strokeWidth={2} /></div>
          <h3 style={{ marginBottom: 6 }}>Couldn't load Mock Center</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 18 }}>{error}</p>
          <button className="btn" onClick={refresh}>Try again</button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="main-content" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px', color: 'var(--text-muted)' }}>
          <Loader2 size={20} strokeWidth={2} className="spin" style={{ verticalAlign: -4, marginRight: 8 }} />Loading your mocks…
        </div>
      </div>
    );
  }

  // Start only the chosen sections that haven't been taken yet, in exam order.
  function startMock(mock, chosenIds) {
    const queue = orderedTests(mock)
      .filter(t => chosenIds.includes(t.id) && !attemptsByTest[t.id])
      .map(t => ({ id: t.id, type: t.type, title: t.title }));
    if (!queue.length) return;
    // TestRunner drops the head of this queue after each section.
    try { sessionStorage.setItem(`mockQueue_${mock.id}`, JSON.stringify(queue)); } catch {}
    navigate(`/practice/${queue[0].type}/${queue[0].id}?mock=${mock.id}&seq=1`);
  }

  const selected = mocks.find(m => m.id === selectedId);
  if (selected) {
    return <MockSetup mock={selected} attemptsByTest={attemptsByTest} access={access[selected.id]} onAccessChange={a => setAccess(x => ({ ...x, [selected.id]: a }))}
      onBack={() => setSelectedId(null)} onStart={startMock}
      onResults={() => navigate(`/mock/results/${selected.id}`)} onSpeaking={() => navigate('/speaking-writing?tab=speaking')} />;
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Full Mock Tests</div>
          <div className="section-head-sub">Choose a mock and ask your teacher to open it. Once it’s open, pick the sections you want to sit and start. Scores are revealed once your teacher has reviewed them.</div>
        </div>
      </div>

      {isGuest && (
        <div className="trial-hint" style={{ marginBottom: 16 }}>
          <KeyRound size={15} />
          <span><b>Full mock tests are for members.</b> Create a free account, then ask your teacher to open a mock — the real exam experience with all four sections, marked by your teacher.</span>
          <button className="btn sm" onClick={() => navigate('/signup')}>Create free account</button>
        </div>
      )}

      {mocks.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><FileStack size={22} strokeWidth={2} /></div>
            <div className="empty-state-title">No mock tests yet</div>
            <div className="empty-state-sub">Ask your teacher to create one from the admin panel.</div>
          </div>
        </div>
      )}

      <div className="mock-grid">
        {mocks.map(mock => {
          const sections = orderedTests(mock);
          const doneCount = sections.filter(t => !!attemptsByTest[t.id]).length;
          const pct = sections.length ? Math.round((doneCount / sections.length) * 100) : 0;
          const finished = sections.length > 0 && doneCount === sections.length;
          return (
            <button type="button" className="mock-card" key={mock.id} onClick={() => setSelectedId(mock.id)} disabled={!sections.length}>
              <div className="mock-card-date">
                <span className="mock-card-day">{new Date(mock.created_at).getDate()}</span>
                <span className="mock-card-month">{new Date(mock.created_at).toLocaleDateString(undefined, { month: 'short' })}</span>
              </div>
              <div className="mock-card-body">
                <div className="mock-card-title">{mock.title}</div>
                <div className="mock-card-sections">
                  {sections.map(t => {
                    const meta = SECTION_META[t.type] || SECTION_META.reading;
                    const Icon = meta.icon;
                    return <span key={t.id} className={`mock-chip${attemptsByTest[t.id] ? ' done' : ''}`} title={t.type}><Icon size={12} strokeWidth={2.2} />{t.type[0].toUpperCase() + t.type.slice(1)}{attemptsByTest[t.id] && <CheckCircle2 size={11} strokeWidth={2.6} />}</span>;
                  })}
                  {!sections.length && <span className="mock-card-empty">No sections yet</span>}
                </div>
                <div className="vocab-progress-bar" style={{ height: 5 }}><div className="vocab-progress-fill" style={{ width: `${pct}%` }} /></div>
              </div>
              {(() => {
                const st = access[mock.id]?.status;
                if (finished) return <span className="mock-card-cta done"><Eye size={14} strokeWidth={2.2} /> Results<ChevronRight size={16} strokeWidth={2.2} /></span>;
                if (st === 'approved') return <span className="mock-card-cta">{doneCount ? 'Continue' : 'Choose'}<ChevronRight size={16} strokeWidth={2.2} /></span>;
                if (st === 'pending') return <span className="mock-card-cta waiting"><Clock size={14} strokeWidth={2.2} /> Requested</span>;
                return <span className="mock-card-cta locked"><Lock size={14} strokeWidth={2.2} /> {st === 'denied' ? 'Request again' : 'Request access'}</span>;
              })()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AccessPanel({ mock, access, onChange }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = access?.status;
  async function request() {
    setBusy(true); setError('');
    try { const r = await api.requestMockAccess(mock.id, note.trim()); onChange({ status: r.status, note: r.note, requested_at: r.requested_at }); setNote(''); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }
  async function cancel() {
    setBusy(true); setError('');
    try { await api.cancelMockAccess(mock.id); onChange(undefined); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  if (status === 'pending') {
    return (
      <div className="mock-access waiting">
        <span className="mock-access-icon"><Clock size={20} strokeWidth={2} /></span>
        <div className="mock-access-main">
          <strong>Request sent — waiting for your teacher</strong>
          <span>Sent {new Date(access.requested_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. You’ll get a message as soon as the mock is opened for you.</span>
          {access.note && <span className="mock-access-note">Your note: “{access.note}”</span>}
        </div>
        <button className="btn secondary sm" onClick={cancel} disabled={busy}>Cancel request</button>
        {error && <div className="error-text">{error}</div>}
      </div>
    );
  }
  return (
    <div className={`mock-access${status === 'denied' ? ' denied' : ''}`}>
      <span className="mock-access-icon"><KeyRound size={20} strokeWidth={2} /></span>
      <div className="mock-access-main">
        <strong>{status === 'denied' ? 'Your last request wasn’t approved' : 'Your teacher opens this mock for you'}</strong>
        <span>{status === 'denied'
          ? (access.reply ? `Teacher’s note: “${access.reply}”` : 'You can ask again — add a note if it helps.')
          : 'Send a request and you’ll be able to start as soon as your teacher approves it.'}</span>
        <textarea className="input mock-access-input" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
          placeholder="Optional note, e.g. “I’d like to sit it on Saturday morning”" />
        {error && <div className="error-text">{error}</div>}
      </div>
      <button className="btn" onClick={request} disabled={busy}>
        {busy ? <Loader2 size={15} className="spin" /> : <Send size={15} strokeWidth={2.2} />} {status === 'denied' ? 'Request again' : 'Request access'}
      </button>
    </div>
  );
}

function MockSetup({ mock, attemptsByTest, access, onAccessChange, onBack, onStart, onResults, onSpeaking }) {
  const sections = orderedTests(mock);
  const open = access?.status === 'approved';
  const available = sections.filter(t => !attemptsByTest[t.id]);
  const [chosen, setChosen] = useState(() => available.map(t => t.id));
  const toggle = id => setChosen(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]));
  const picked = available.filter(t => chosen.includes(t.id));
  const totalMin = picked.reduce((a, t) => a + (Number(t.duration_minutes) || 0), 0);
  const allDone = available.length === 0;

  return (
    <div style={{ maxWidth: 760 }}>
      <button type="button" className="back-link" onClick={onBack}><ArrowLeft size={14} strokeWidth={2.2} /> All mocks</button>
      <div className="section-head">
        <div>
          <div className="section-head-title">{mock.title}</div>
          <div className="section-head-sub icon-text"><CalendarDays size={14} strokeWidth={2.2} /> {new Date(mock.created_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
        {sections.some(t => attemptsByTest[t.id]) && (
          <button className="btn secondary" onClick={onResults}><Eye size={14} strokeWidth={2.2} /> Results</button>
        )}
      </div>

      <div className="card">
        {!allDone && !open && <AccessPanel mock={mock} access={access} onChange={onAccessChange} />}
        <h3>{allDone ? 'All sections done' : open ? 'Which sections do you want to sit?' : 'Sections in this mock'}</h3>
        {!allDone && open && <p className="card-sub">They run back to back in exam order. Each section can only be taken once.</p>}
        <div className="mock-setup-list">
          {sections.map(t => {
            const meta = SECTION_META[t.type] || SECTION_META.reading;
            const Icon = meta.icon;
            const attempt = attemptsByTest[t.id];
            const on = open && !attempt && chosen.includes(t.id);
            return (
              <label key={t.id} className={`mock-setup-item${attempt ? ' done' : ''}${on ? ' on' : ''}`} style={{ '--card-accent': meta.color }}>
                <input type="checkbox" checked={on} disabled={!!attempt || !open} onChange={() => toggle(t.id)} />
                <span className="mock-setup-icon"><Icon size={17} strokeWidth={2} /></span>
                <span className="mock-setup-main">
                  <span className="mock-setup-title">{t.type[0].toUpperCase() + t.type.slice(1)}</span>
                  <span className="mock-setup-sub">{t.title}{t.duration_minutes ? ` · ${t.duration_minutes} min` : ''}</span>
                </span>
                {attempt
                  ? (attempt.status === 'pending_review'
                    ? <span className="badge pending">Submitted · in review</span>
                    : <span className="badge reviewed"><CheckCircle2 size={11} strokeWidth={2.5} /> Done</span>)
                  : null}
              </label>
            );
          })}
          <div className="mock-setup-item done">
            <span style={{ width: 15 }} />
            <span className="mock-setup-icon" style={{ '--card-accent': SECTION_META.speaking.color }}><Mic size={17} strokeWidth={2} /></span>
            <span className="mock-setup-main">
              <span className="mock-setup-title">Speaking</span>
              <span className="mock-setup-sub">Live session with your teacher</span>
            </span>
            <button type="button" className="btn secondary sm" onClick={onSpeaking}>Book a session</button>
          </div>
        </div>

        {!allDone && open && (
          <div className="mock-setup-foot">
            <div className="mock-setup-summary">
              {picked.length
                ? <><strong>{picked.map(t => t.type[0].toUpperCase() + t.type.slice(1)).join(' → ')}</strong>{totalMin ? <span> · about {totalMin} min</span> : null}</>
                : <span>Pick at least one section.</span>}
            </div>
            <button className="btn" disabled={!picked.length} onClick={() => onStart(mock, picked.map(t => t.id))}>
              <PlayCircle size={15} strokeWidth={2.2} /> Start {picked.length === available.length && picked.length > 1 ? 'full mock' : picked.length === 1 ? picked[0].type : `${picked.length} sections`}
            </button>
          </div>
        )}
      </div>
      {!allDone && open && (
        <div className="card notice-card" style={{ marginTop: 14 }}>
          <AlertTriangle size={16} strokeWidth={2} className="notice-card-icon" style={{ color: 'var(--warn)' }} />
          <div>Once you start, stay in this window: switching tabs submits the section automatically, just like the real exam.</div>
        </div>
      )}
    </div>
  );
}
