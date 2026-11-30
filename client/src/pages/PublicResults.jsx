import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Lock, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

function cell(sec, withRaw = true) {
  if (!sec) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  if (sec.pending) return <span className="badge pending">Pending</span>;
  return (
    <span>
      <strong>{sec.band != null ? sec.band.toFixed(1) : '—'}</strong>
      {withRaw && sec.raw != null && (
        <span style={{ color: 'var(--text-muted)', fontSize: 12, marginLeft: 6 }}>
          {sec.raw}{sec.total ? `/${sec.total}` : ''}
        </span>
      )}
    </span>
  );
}

// Public, login-free results table for one test day. Refreshes itself every
// minute so students can keep it open while the teacher releases results.
export default function PublicResults() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [myCode, setMyCode] = useState(null);
  const { user } = useAuth() || {};

  function load() {
    api.publicSheet(token)
      .then(d => { setData(d); setError(null); })
      .catch(err => setError(err.message || 'Could not load results.'));
  }
  useEffect(() => {
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Anonymous sheets: a logged-in student can see which code is theirs.
  useEffect(() => {
    if (!data?.anonymous || !user) { setMyCode(null); return; }
    api.mySheetCode(token).then(r => setMyCode(r.code || null)).catch(() => setMyCode(null));
  }, [data?.anonymous, user, token]);

  const anon = !!data?.anonymous;
  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return q ? data.rows.filter(r => (anon ? r.code : r.name).toLowerCase().includes(q)) : data.rows;
  }, [data, search, anon]);

  const shell = { maxWidth: 980, margin: '0 auto', padding: '32px 16px' };

  if (error) {
    return (
      <div style={shell}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div className="auth-icon"><Lock size={24} strokeWidth={2} /></div>
          <h3>{error}</h3>
          <p style={{ color: 'var(--text-muted)' }}>Check the link, or ask your teacher for a new one.</p>
        </div>
      </div>
    );
  }
  if (!data) {
    return <div style={shell}><div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}><Loader2 size={20} strokeWidth={2} className="spin" style={{ verticalAlign: -4, marginRight: 8 }} />Loading results…</div></div>;
  }

  const dateStr = data.exam_date
    ? new Date(String(data.exam_date).slice(0, 10) + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : null;

  return (
    <div style={shell}>
      <div style={{ marginBottom: 18 }}>
        <div className="welcome-title">{data.title}</div>
        <div className="welcome-sub">
          {dateStr && <>{dateStr} · </>}{data.rows.length} student{data.rows.length === 1 ? '' : 's'}
          {' '}· Listening & Reading shown as band (correct answers)
        </div>
      </div>

      {anon && (
        <div className="card notice-card" style={{ marginBottom: 14 }}>
          <Lock size={16} strokeWidth={2} className="notice-card-icon" />
          <div>
          {myCode
            ? <>Names are hidden. <strong>Your code is <span style={{ fontFamily: 'monospace', letterSpacing: 1 }}>{myCode}</span></strong> — your row is highlighted below.</>
            : user
              ? <>Names are hidden. We couldn’t find a result for your account on this sheet. If you took the paper test, ask your teacher for your code.</>
              : <>Names are hidden. <strong>Log in</strong> to see which code is yours, or ask your teacher for your code.</>}
          </div>
        </div>
      )}

      <div className="card">
        <input
          className="input"
          style={{ maxWidth: 280, marginBottom: 14 }}
          placeholder={anon ? 'Search your code…' : 'Search your name…'}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <table className="simple-table">
          <thead>
            <tr><th>{anon ? 'Code' : 'Student'}</th><th>Listening</th><th>Reading</th><th>Writing</th><th>Speaking</th><th>Overall</th><th>Test</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} style={myCode && r.code === myCode ? { background: 'var(--accent-soft)' } : undefined}>
                <td style={{ fontWeight: 600, fontFamily: anon ? 'monospace' : undefined, letterSpacing: anon ? 1 : undefined }}>
                  {anon ? r.code : r.name}
                  {myCode && r.code === myCode && <span className="badge accent" style={{ marginLeft: 8 }}>You</span>}
                </td>
                <td>{cell(r.listening)}</td>
                <td>{cell(r.reading)}</td>
                <td>{cell(r.writing, false)}</td>
                <td>{cell(r.speaking, false)}</td>
                <td style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 15 }}>
                  {r.overall != null ? r.overall.toFixed(1) : <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>—</span>}
                </td>
                <td style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>{r.source === 'cdi' ? 'CDI' : 'Paper'}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>{data.rows.length ? 'No student matches that.' : 'No results yet — check back soon.'}</td></tr>
            )}
          </tbody>
        </table>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 12 }}>
          “Pending” means your teacher hasn’t released that section yet. Overall appears once Listening, Reading and Writing are in. This page updates automatically.
        </p>
      </div>
    </div>
  );
}
