import { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Clock, CalendarDays, Flame, Trophy, Trash2 } from 'lucide-react';
import { STUDY_SKILLS, fmtDuration } from '../context/StudyTimerContext';

const SKILL = Object.fromEntries(STUDY_SKILLS.map(s => [s.key, s]));
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Monday of the current local week, as YYYY-MM-DD strings for each weekday.
function weekDates() {
  const d = new Date(); const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return DAYS.map((_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return x.toLocaleDateString('en-CA'); });
}

export function StudyTiles({ totals }) {
  const t = totals || {};
  const diff = (t.this_week || 0) - (t.last_week || 0);
  return (
    <div className="metric-grid">
      <div className="metric-tile"><div className="metric-tile-icon"><Clock size={18} strokeWidth={2} /></div>
        <div><div className="metric-tile-value">{fmtDuration(t.today)}</div><div className="metric-tile-label">Today · {t.today_sessions || 0} session{t.today_sessions === 1 ? '' : 's'}</div></div></div>
      <div className="metric-tile"><div className="metric-tile-icon"><CalendarDays size={18} strokeWidth={2} /></div>
        <div><div className="metric-tile-value">{fmtDuration(t.this_week)}</div>
          <div className="metric-tile-label">This week {t.last_week ? <span style={{ color: diff >= 0 ? 'var(--ok)' : 'var(--bad)' }}>{diff >= 0 ? '+' : '−'}{fmtDuration(Math.abs(diff))} vs last</span> : ''}{t.course_week ? <> · {fmtDuration(t.course_week)} in courses</> : ''}</div></div></div>
      <div className="metric-tile" style={{ '--tile-accent': 'var(--warn)', '--tile-accent-soft': 'var(--warn-soft)' }}><div className="metric-tile-icon"><Flame size={18} strokeWidth={2} /></div>
        <div><div className="metric-tile-value">{t.streak_days || 0} day{t.streak_days === 1 ? '' : 's'}</div><div className="metric-tile-label">Study streak</div></div></div>
      <div className="metric-tile" style={{ '--tile-accent': 'var(--ok)', '--tile-accent-soft': 'var(--ok-soft)' }}><div className="metric-tile-icon"><Trophy size={18} strokeWidth={2} /></div>
        <div><div className="metric-tile-value">{fmtDuration(t.all_time)}</div><div className="metric-tile-label">All time · {t.session_count || 0} sessions</div></div></div>
    </div>
  );
}

export function WeekChart({ week }) {
  const data = useMemo(() => {
    const dates = weekDates();
    return dates.map((date, i) => {
      const row = { name: DAYS[i], date };
      for (const s of STUDY_SKILLS) row[s.key] = 0;
      (week || []).filter(w => w.day === date).forEach(w => { row[w.skill] = Math.round(w.seconds / 60); });
      return row;
    });
  }, [week]);
  const used = STUDY_SKILLS.filter(s => data.some(d => d[s.key] > 0));
  const todayIdx = (new Date().getDay() + 6) % 7;

  return (
    <div>
      <div style={{ height: 220 }}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="name" stroke="var(--border)" tick={({ x, y, payload, index }) => (
              <text x={x} y={y + 12} textAnchor="middle" fontSize={12} fontWeight={index === todayIdx ? 800 : 500}
                fill={index === todayIdx ? 'var(--accent)' : 'var(--text-muted)'}>{payload.value}</text>
            )} tickLine={false} />
            <YAxis stroke="var(--border)" tick={{ fill: 'var(--text-muted)' }} fontSize={11} tickLine={false} axisLine={false} unit="m" width={42} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'var(--surface-alt)' }} formatter={(v, k) => [`${v} min`, SKILL[k]?.label || k]} />
            {(used.length ? used : [STUDY_SKILLS[0]]).map((s, i, arr) => (
              <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} radius={i === arr.length - 1 ? [5, 5, 0, 0] : [0, 0, 0, 0]} maxBarSize={38} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {used.length > 0 && (
        <div className="study-legend">
          {used.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
        </div>
      )}
    </div>
  );
}

export function SkillBreakdown({ bySkill }) {
  const rows = bySkill || [];
  const max = Math.max(1, ...rows.map(r => r.seconds));
  if (!rows.length) return <div className="ct-empty">No study time logged yet.</div>;
  return (
    <div className="study-skill-list">
      {rows.map(r => (
        <div className="study-skill-row" key={r.skill}>
          <div className="study-skill-head">
            <span className="study-skill-name">{SKILL[r.skill]?.label || r.skill}</span>
            <span className="study-skill-time">{fmtDuration(r.seconds)}<span> · {fmtDuration(r.week_seconds)} this week</span></span>
          </div>
          <div className="weak-row-track"><div className="weak-row-fill" style={{ width: `${(r.seconds / max) * 100}%`, background: SKILL[r.skill]?.color }} /></div>
        </div>
      ))}
    </div>
  );
}

export function RecentSessions({ recent, onDelete }) {
  if (!recent?.length) return <div className="ct-empty">Your finished focus blocks will show up here.</div>;
  return (
    <div className="study-recent">
      {recent.map(s => (
        <div className="study-recent-row" key={s.id}>
          <i style={{ background: SKILL[s.skill]?.color }} />
          <span className="study-recent-skill">{SKILL[s.skill]?.label || s.skill}{s.course_title && <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}> · {s.course_title}</span>}</span>
          <span className="study-recent-when">{new Date(s.ended_at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
          <span className="study-recent-dur">{fmtDuration(s.seconds)}</span>
          {onDelete && <button className="icon-btn" onClick={() => onDelete(s)} aria-label="Delete session" title="Delete"><Trash2 size={13} strokeWidth={2} /></button>}
        </div>
      ))}
    </div>
  );
}
