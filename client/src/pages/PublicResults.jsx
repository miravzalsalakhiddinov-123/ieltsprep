import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';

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

  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return q ? data.rows.filter(r => r.name.toLowerCase().includes(q)) : data.rows;
  }, [data, search]);

  const shell = { maxWidth: 980, margin: '0 auto', padding: '32px 16px' };

  if (error) {
    return (
      <div style={shell}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🔒</div>
          <h3>{error}</h3>
          <p style={{ color: 'var(--text-muted)' }}>Check the link, or ask your teacher for a new one.</p>
        </div>
      </div>
    );
  }
  if (!data) {
    return <div style={shell}><div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Loading results…</div></div>;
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

      <div className="card">
        <input
          className="input"
          style={{ maxWidth: 280, marginBottom: 14 }}
          placeholder="Search your name…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <table className="simple-table">
          <thead>
            <tr><th>Student</th><th>Listening</th><th>Reading</th><th>Writing</th><th>Speaking</th><th>Overall</th><th>Test</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td style={{ fontWeight: 600 }}>{r.name}</td>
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
              <tr><td colSpan={7} style={{ color: 'var(--text-muted)' }}>{data.rows.length ? 'No student matches that name.' : 'No results yet — check back soon.'}</td></tr>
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
