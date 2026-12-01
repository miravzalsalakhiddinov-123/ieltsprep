import { useEffect, useMemo, useState } from 'react';
import { Search, Check, X, UserPlus, UserMinus, CalendarClock, Inbox } from 'lucide-react';
import { api } from '../../../api/client';

const fmt = d => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const toDateInput = d => (d ? new Date(d).toLocaleDateString('en-CA') : '');
const endOfDay = s => (s ? new Date(`${s}T23:59:59`).toISOString() : null);

function Row({ s, courseId, reload }) {
  const [mode, setMode] = useState(null); // grant | edit | approve | decline
  const [expires, setExpires] = useState(toDateInput(s.expires_at));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pending = s.request_status === 'pending';
  const expired = !s.active && s.expires_at && !s.revoked_at && new Date(s.expires_at) < new Date();

  async function act() {
    setBusy(true); setErr('');
    try {
      if (mode === 'approve') await api.adminDecideRequest(s.request_id, { action: 'approve', expires_at: endOfDay(expires), note });
      else if (mode === 'decline') await api.adminDecideRequest(s.request_id, { action: 'decline', note });
      else await api.adminGrantAccess(courseId, s.id, { expires_at: endOfDay(expires), note });
      setMode(null); reload();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  async function revoke() {
    if (!confirm(`Remove ${s.name}'s access? Their progress is kept if you grant access again later.`)) return;
    await api.adminRevokeAccess(courseId, s.id); reload();
  }

  return (
    <div className={`req-item${pending ? ' pending' : s.active ? ' confirmed' : ''}`}>
      <div className="req-item-main">
        <div style={{ fontWeight: 700 }}>{s.name} <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 12.5 }}>@{s.username}</span></div>
        <div className="req-item-when" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
          {s.active ? <span className="badge reviewed">Has access</span> : expired ? <span className="badge neutral">Expired {fmt(s.expires_at)}</span> : s.revoked_at ? <span className="badge neutral">Revoked {fmt(s.revoked_at)}</span> : <span className="badge neutral">No access</span>}
          {s.active && (s.expires_at ? <span><CalendarClock size={12} style={{ verticalAlign: -2 }} /> until {fmt(s.expires_at)}</span> : <span>no expiry</span>)}
          {pending && <span className="badge pending"><Inbox size={11} /> Requested {fmt(s.requested_at)}</span>}
          {s.request_status === 'declined' && !s.active && <span className="badge neutral">Request declined</span>}
        </div>
        {pending && s.request_message && <div className="req-item-note muted">“{s.request_message}”</div>}
        {mode && (
          <div className="req-act-form">
            {mode !== 'decline' && (
              <div className="field" style={{ marginBottom: 8 }}><label>Access until (leave empty for no expiry)</label>
                <input className="input" type="date" min={new Date().toLocaleDateString('en-CA')} value={expires} onChange={e => setExpires(e.target.value)} style={{ maxWidth: 200 }} /></div>
            )}
            <div className="field" style={{ marginBottom: 8 }}><label>{mode === 'decline' ? 'Reason (sent to the student, optional)' : 'Note (optional)'}</label>
              <input className="input" value={note} onChange={e => setNote(e.target.value)} /></div>
            {err && <div className="error-text">{err}</div>}
            <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
              <button className={`btn sm${mode === 'decline' ? ' danger' : ''}`} disabled={busy} onClick={act}>
                {mode === 'approve' ? 'Approve & notify' : mode === 'decline' ? 'Decline & notify' : mode === 'edit' ? 'Save' : 'Grant access'}
              </button>
              <button className="btn secondary sm" onClick={() => setMode(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      {!mode && (
        <div className="row-actions req-item-actions">
          {pending && <>
            <button className="btn sm" onClick={() => setMode('approve')}><Check size={13} strokeWidth={2.4} /> Approve</button>
            <button className="btn secondary sm" onClick={() => setMode('decline')}><X size={13} strokeWidth={2.4} /> Decline</button>
          </>}
          {!pending && !s.active && <button className="btn secondary sm" onClick={() => { setExpires(''); setMode('grant'); }}><UserPlus size={13} /> Grant</button>}
          {s.active && <button className="btn secondary sm" onClick={() => setMode('edit')}><CalendarClock size={13} /> Expiry</button>}
          {s.active && <button className="btn secondary sm" onClick={revoke}><UserMinus size={13} /> Revoke</button>}
        </div>
      )}
    </div>
  );
}

export default function AccessTab({ course }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const load = () => api.adminCourseAccess(course.id).then(setList).catch(e => setError(e.message));
  useEffect(() => { load(); }, [course.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (list || []).filter(s => {
    if (q && !`${s.name} ${s.username} ${s.email || ''}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'requests') return s.request_status === 'pending';
    if (filter === 'access') return s.active;
    if (filter === 'none') return !s.active;
    return true;
  }), [list, q, filter]);
  const pendingN = (list || []).filter(s => s.request_status === 'pending').length;
  const activeN = (list || []).filter(s => s.active).length;

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
        <div className="course-search" style={{ flex: 1, minWidth: 220 }}><Search size={15} /><input className="input" placeholder="Search students…" value={q} onChange={e => setQ(e.target.value)} /></div>
        <div className="seg-tabs">
          {[['all', 'All'], ['requests', `Requests${pendingN ? ` (${pendingN})` : ''}`], ['access', `With access (${activeN})`], ['none', 'No access']].map(([k, l]) => (
            <button key={k} className={`seg-tab${filter === k ? ' active' : ''}`} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {!list ? <div className="test-item-skeleton" style={{ height: 200 }} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.map(s => <Row key={s.id} s={s} courseId={course.id} reload={load} />)}
          {shown.length === 0 && <div className="card-sub" style={{ margin: 0 }}>No students match.</div>}
        </div>
      )}
    </div>
  );
}
