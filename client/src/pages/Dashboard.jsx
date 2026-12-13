import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AreaChart, Area, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { Bell, Flame, Target, CheckCircle2, BookOpen, ArrowUpRight, Timer, Layers, BarChart3, SpellCheck2, GraduationCap } from 'lucide-react';
import { fmtDuration } from '../context/StudyTimerContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { TrialChecklist } from '../context/TrialContext';
import { roundBand, displayBand, formatBand } from '../utils/band';

const SECTION_COLORS = { reading: '#5651c9', listening: '#2e9aa6', writing: '#b97a1f' };
const SECTIONS = ['reading', 'listening', 'writing', 'speaking'];
const LISTENING_LINE = '#2fbf88';

const localDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// This week (Mon–Sun) with a dot for every day with a finished test, plus the current streak.
function WeekStrip({ days }) {
  const today = new Date();
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, k) => { const d = new Date(monday); d.setDate(monday.getDate() + k); return d; });
  let streak = 0;
  const d = new Date(today);
  if (!days.has(localDay(d))) d.setDate(d.getDate() - 1);          // today not done yet — count up to yesterday
  while (days.has(localDay(d))) { streak++; d.setDate(d.getDate() - 1); }
  const done = week.filter(x => days.has(localDay(x))).length;
  return (
    <div className="card week-card">
      <div className="week-head">
        <div>
          <h3>This week</h3>
          <div className="card-sub">{done ? `${done} day${done > 1 ? 's' : ''} with practice` : 'Finish a test today to start your streak'}</div>
        </div>
        <div className={`streak-pill${streak ? ' on' : ''}`}><Flame size={15} /> {streak} day{streak === 1 ? '' : 's'}</div>
      </div>
      <div className="week-days">
        {week.map((x, k) => {
          const isToday = localDay(x) === localDay(today);
          const on = days.has(localDay(x));
          return (
            <div key={k} className={`week-day${on ? ' on' : ''}${isToday ? ' today' : ''}${x > today ? ' future' : ''}`}>
              <span className="wd-name">{x.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2)}</span>
              <span className="wd-dot">{on ? <CheckCircle2 size={14} strokeWidth={2.6} /> : x.getDate()}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [progress, setProgress] = useState(null);
  const [latest, setLatest] = useState(null);
  const [inbox, setInbox] = useState([]);
  const [motivation, setMotivation] = useState(undefined); // undefined = loading
  const [trend, setTrend] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [studyWeek, setStudyWeek] = useState(null);
  const notifRef = useRef(null);
  const [days, setDays] = useState(null);   // ISO dates (YYYY-MM-DD) the student practised on
  const [deckCount, setDeckCount] = useState(null);

  useEffect(() => {
    api.progress().then(setProgress);
    api.latestResults().then(setLatest);
    api.inbox().then(rows => setInbox(rows.slice(0, 12)));
    api.latestMotivation().then(m => setMotivation(m || null)).catch(() => setMotivation(null));
    api.unreadCount().then(r => setUnreadCount(r?.count ?? 0));
    api.studySummary().then(sm => setStudyWeek(sm?.totals?.this_week ?? 0)).catch(() => {});
    loadTrend();
    api.myAttempts().then(rows => setDays(new Set((rows || []).map(a => a.finished_at && localDay(new Date(a.finished_at))).filter(Boolean)))).catch(() => setDays(new Set()));
    api.myDecks().then(d => setDeckCount((d || []).length)).catch(() => {});
  }, []);

  useEffect(() => {
    function onClick(e) { if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false); }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  async function loadTrend() {
    // full tests only — single passage/part practice isn't comparable
    const full = rows => (rows || []).filter(a => a.part_scope !== 'part');
    const [reading, listening, writing] = (await Promise.all([
      api.myAttempts('reading'), api.myAttempts('listening'), api.myAttempts('writing')
    ])).map(full);
    const maxLen = Math.max(reading.length, listening.length, writing.length);
    const rows = [];
    for (let i = 0; i < maxLen; i++) {
      rows.push({
        name: `#${i + 1}`,
        reading: reading[i] ? displayBand(reading[i]) : null,
        listening: listening[i] ? displayBand(listening[i]) : null,
        writing: writing[i] ? displayBand(writing[i]) : null
      });
    }
    setTrend(rows);
  }

  async function openMessage(m) {
    if (!m.read_at) await api.markRead(m.id);
    if (m.link && m.link.startsWith('/')) navigate(m.link);
    else if (m.attempt_mock_id) navigate(`/mock/results/${m.attempt_mock_id}`);
    else if (m.attempt_id) navigate(`/analytics?attempt=${m.attempt_id}`);
    else setInbox(rows => rows.map(r => r.id === m.id ? { ...r, read_at: r.read_at || 'now' } : r));
  }
  function bandDisplay(a) {
    if (!a) return '–';
    const band = displayBand(a);
    if (band != null) return formatBand(band);
    return a.status === 'pending_review' ? 'Pending' : '–';
  }
  function overall(l) {
    if (!l) return '–';
    const vals = SECTIONS.map(s => l[s] ? displayBand(l[s]) : null).filter(v => v != null);
    if (!vals.length) return '–';
    return roundBand(vals.reduce((a, b) => a + b, 0) / vals.length);
  }

  const pct = progress?.overallPercent ?? 0;
  const testsCompleted = progress ? Object.values(progress.byType).reduce((a, t) => a + t.done, 0) : 0;
  const initial = (user?.name || '?').trim().charAt(0).toUpperCase();
  const firstName = user?.role === 'guest' ? 'there' : ((user?.name || '').trim().split(/\s+/)[0] || 'there');

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  // "What should I study next?" — pick the practice-able skill (reading,
  // listening, writing) with the lowest revealed band so far. Speaking is
  // excluded since it's scored manually and isn't something students queue
  // up for themselves from here.
  const focusSection = (() => {
    const scored = ['reading', 'listening', 'writing']
      .map(s => ({ s, band: latest?.[s] ? displayBand(latest[s]) : null }))
      .filter(x => x.band != null);
    if (!scored.length) return null;
    return scored.reduce((min, cur) => (cur.band < min.band ? cur : min));
  })();

  return (
    <div>
      {/* ---- Top bar: greeting, take a test, notifications, inbox, user chip ---- */}
      <div className="dash-topbar">
        <div>
          <div className="welcome-title">{greeting}, {firstName}</div>
        </div>
        <div className="dash-icons">
          <button className="pill-btn" onClick={() => navigate('/practice')}>Take a Test</button>
          <div className="notif-wrap" ref={notifRef}>
            <button className="icon-circle" title="Inbox" aria-label={`Inbox${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`} aria-haspopup="true" aria-expanded={notifOpen} onClick={() => setNotifOpen(o => !o)}>
              <Bell size={18} strokeWidth={2} />
              {unreadCount > 0 && <span className="icon-badge">{unreadCount}</span>}
            </button>
            {notifOpen && (
              <div className="notif-menu">
                <div className="notif-menu-title">Inbox</div>
                <div className="notif-menu-list">
                  {inbox.length === 0 && <div className="notif-menu-empty">No messages yet.</div>}
                  {inbox.map(m => (
                    <div key={m.id} className={'notif-menu-item' + (!m.read_at ? ' unread' : '')}
                      onClick={() => { openMessage(m); setNotifOpen(false); }}>
                      <div className="notif-menu-from">{m.from_name} · {new Date(m.created_at).toLocaleDateString()}</div>
                      <div className="notif-menu-body">{m.body}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="user-chip" role="link" tabIndex={0} title="Account" onClick={() => navigate('/account')} onKeyDown={e => e.key === 'Enter' && navigate('/account')}>
            <span className="user-chip-name">{user?.name}</span>
            <div className="avatar-circle">{initial}</div>
          </div>
        </div>
      </div>

      <TrialChecklist />

      {/* ---- "What should I study next?" — surfaces the weakest scored skill ---- */}
      {focusSection && (
        <div className="card focus-card">
          <div className="hub-card-icon" style={{ '--card-accent': SECTION_COLORS[focusSection.s], width: 36, height: 36, borderRadius: 10, margin: 0, flexShrink: 0 }}>
            <Target size={17} strokeWidth={2} color={SECTION_COLORS[focusSection.s]} />
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="focus-card-title">
              Focus on {focusSection.s[0].toUpperCase() + focusSection.s.slice(1)}
            </div>
          </div>
          <button className="pill-btn sm" onClick={() => navigate(`/practice?skill=${focusSection.s}`)}>Practise now</button>
        </div>
      )}

      {/* ---- Hero row: inline scores + overall band, and a side stack of stats ---- */}
      <div className="dash-hero-row">
        <div className="hero-scores-card">
          <div className="hero-scores-grid">
            {SECTIONS.map(s => (
              <div className="hero-score-pair" key={s} onClick={() => navigate(s === 'speaking' ? '/speaking-writing?tab=speaking' : s === 'writing' ? '/speaking-writing?tab=writing' : `/practice?skill=${s}`)}>
                {s[0].toUpperCase() + s.slice(1)}: <b>{bandDisplay(latest?.[s])}</b>
              </div>
            ))}
          </div>
          <div className="hero-overall">
            <div className="hero-overall-value">{overall(latest)}</div>
            <button className="pill-btn secondary" onClick={() => navigate('/analytics')}>View History</button>
          </div>
        </div>

        <div className="dash-hero-side">
          <div className="hero-stat-card">
            <div className="hero-stat-icon"><CheckCircle2 size={18} strokeWidth={2.4} /></div>
            <div className="val">{testsCompleted}</div>
            <div className="lbl">Tests completed</div>
          </div>
          <div className="hero-mini-card" onClick={() => navigate('/courses')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BookOpen size={16} strokeWidth={2.2} color="var(--accent)" />
              <span>Courses</span>
            </div>
            <ArrowUpRight size={16} strokeWidth={2.2} color="var(--text-muted)" />
          </div>
          <div className="hero-mini-card" onClick={() => navigate('/study')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Timer size={16} strokeWidth={2.2} color="var(--accent)" />
              <span>Study timer</span>
            </div>
            <span className="hero-mini-meta">{studyWeek == null ? '' : `${fmtDuration(studyWeek)} this week`}<ArrowUpRight size={16} strokeWidth={2.2} color="var(--text-muted)" /></span>
          </div>
        </div>
      </div>

      {/* ---- Listening trend + completion pie + motivation, deliberately uneven sizes ---- */}
      <div className="dash-bento-row">
        <div className="card listening-card">
          <h3 style={{ marginBottom: 2 }}>Listening</h3>
          <div className="card-sub" style={{ margin: '0 0 8px' }}>Band trend</div>
          <div style={{ height: 100 }}>
            <ResponsiveContainer>
              <AreaChart data={trend} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="listeningFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={LISTENING_LINE} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={LISTENING_LINE} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <YAxis domain={[0, 9]} ticks={[0, 3, 6, 9]} tick={{ fill: 'var(--text-muted)' }} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={l => `Attempt ${l}`} formatter={v => [formatBand(v), 'Listening']} cursor={{ stroke: 'var(--border)' }} />
                <Area type="monotone" dataKey="listening" stroke={LISTENING_LINE} strokeWidth={2.5}
                  fill="url(#listeningFill)" connectNulls dot={false} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card pie-card">
          <h3 style={{ alignSelf: 'flex-start' }}>Completed</h3>
          <div className="pie-wrap">
            <div className="pie" style={{ background: `conic-gradient(var(--accent) ${pct * 3.6}deg, var(--accent-soft) 0deg)` }} />
            <div className="pie-badge">
              <div className="pct">{pct}%</div>
              <div className="lbl">done</div>
            </div>
          </div>
        </div>

        <div className="card motivation-square motivation-bento">
          <div className="motivation-square-icon"><Flame size={22} strokeWidth={2} /></div>
          <div className={`motivation-square-text motivation-square-text-lg${motivation === undefined ? ' loading' : ''}`}>
            {motivation === undefined ? '\u00a0' : motivation?.message || 'Keep going — every practice test brings you closer to your target band.'}
          </div>
        </div>
      </div>

      {/* ---- This week + quick start ---- */}
      <div className="dash-extra-row">
        {days ? <WeekStrip days={days} /> : <div className="card week-card" />}
        <div className="quick-grid">
          {[
            { to: '/vocabulary', icon: Layers, label: 'My flashcards', sub: deckCount == null ? 'Words you are learning' : deckCount ? `${deckCount} deck${deckCount > 1 ? 's' : ''}` : 'Make your first deck', color: '#7c3aed' },
            { to: '/speaking-writing?tab=writing&view=models', icon: BarChart3, label: 'Task 1 models', sub: '92 model reports', color: '#2563eb' },
            { to: '/grammar', icon: SpellCheck2, label: 'Grammar', sub: 'Rules + diagnostic test', color: '#0d9488' },
            { to: '/courses', icon: GraduationCap, label: 'Courses', sub: 'Step-by-step lessons', color: '#d97706' }
          ].map(t => (
            <button key={t.to} className="quick-tile" style={{ '--qt': t.color }} onClick={() => navigate(t.to)}>
              <span className="quick-ic"><t.icon size={17} /></span>
              <span className="quick-main"><b>{t.label}</b><small>{t.sub}</small></span>
              <ArrowUpRight size={15} className="quick-arrow" />
            </button>
          ))}
        </div>
      </div>

    </div>
  );
}
