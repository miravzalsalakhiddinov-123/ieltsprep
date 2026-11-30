import { useEffect, useMemo, useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { api } from '../../api/client';
import { fmtDuration } from '../../context/StudyTimerContext';
import { StudyTiles, WeekChart, SkillBreakdown, RecentSessions } from '../../components/StudyReport';

function StudentReport({ id, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => { api.studentStudy(id).then(setData).catch(() => setData({ error: true })); }, [id]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 860 }} onClick={e => e.stopPropagation()}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>{data?.student?.name || 'Study report'}</h3>
          <button className="icon-circle" onClick={onClose} aria-label="Close"><X size={16} strokeWidth={2} /></button>
        </div>
        {!data && <div style={{ color: 'var(--text-muted)' }}><Loader2 size={16} className="spin" style={{ verticalAlign: -3 }} /> Loading…</div>}
        {data?.error && <div className="error-text">Could not load this report.</div>}
        {data?.totals && (
          <>
            <StudyTiles totals={data.totals} />
            <div className="card" style={{ marginBottom: 14, boxShadow: 'none' }}><h3>This week</h3><WeekChart week={data.week} /></div>
            <div className="grid grid-2">
              <div className="card" style={{ boxShadow: 'none' }}><h3>By skill</h3><SkillBreakdown bySkill={data.by_skill} /></div>
              <div className="card" style={{ boxShadow: 'none' }}><h3>Recent sessions</h3><RecentSessions recent={data.recent} /></div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminStudy() {
  const [rows, setRows] = useState(null);
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);
  useEffect(() => { api.studyOverview().then(setRows).catch(() => setRows([])); }, []);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows || []).filter(r => !q || `${r.name} ${r.username}`.toLowerCase().includes(q));
  }, [rows, search]);
  const weekTotal = (rows || []).reduce((a, r) => a + r.this_week, 0);
  const active = (rows || []).filter(r => r.this_week > 0).length;

  return (
    <div>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Study Time</div>
          <div className="welcome-sub">How long each student has studied with the timer. Weeks start on Monday.</div>
        </div>
      </div>
      <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <div className="metric-tile"><div><div className="metric-tile-value">{fmtDuration(weekTotal)}</div><div className="metric-tile-label">Studied this week, all students</div></div></div>
        <div className="metric-tile"><div><div className="metric-tile-value">{active}/{rows?.length ?? 0}</div><div className="metric-tile-label">Students active this week</div></div></div>
      </div>
      <div className="card">
        <input className="input" style={{ maxWidth: 280, marginBottom: 14 }} placeholder="Search student…" value={search} onChange={e => setSearch(e.target.value)} />
        <table className="simple-table">
          <thead><tr><th>Student</th><th>Today</th><th>This week</th><th>Last week</th><th>All time</th><th>Last session</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>Loading…</td></tr>}
            {rows && shown.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>No students.</td></tr>}
            {shown.map(r => (
              <tr key={r.id} className="clickable-row" onClick={() => setOpenId(r.id)}>
                <td style={{ fontWeight: 600 }}>{r.name}</td>
                <td>{r.today ? fmtDuration(r.today) : '—'}</td>
                <td style={{ fontWeight: 700, color: r.this_week ? 'var(--accent)' : 'var(--text-muted)' }}>{r.this_week ? fmtDuration(r.this_week) : '—'}</td>
                <td>{r.last_week ? fmtDuration(r.last_week) : '—'}</td>
                <td>{r.all_time ? fmtDuration(r.all_time) : '—'}</td>
                <td style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{r.last_session_at ? new Date(r.last_session_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openId && <StudentReport id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
