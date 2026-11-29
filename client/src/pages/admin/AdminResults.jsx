import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import AnswersTable from '../../components/AnswersTable';

const TYPE_META = {
  reading: { label: 'Reading', icon: '📖' },
  listening: { label: 'Listening', icon: '🎧' },
  writing: { label: 'Writing', icon: '✍️' },
  speaking: { label: 'Speaking', icon: '🗣️' }
};

function bandOf(a) {
  return a.band_final ?? a.band_estimate ?? null;
}

function statusBadge(a) {
  if (a.status === 'pending_review') return <span className="badge pending">Pending review</span>;
  if (a.status === 'reviewed') return <span className="badge reviewed">Reviewed</span>;
  return <span className="badge reviewed">Completed</span>;
}

export default function AdminResults() {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const [resettingId, setResettingId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [selected, setSelected] = useState(() => new Set());

  function refresh() {
    setLoading(true);
    api.allResults().then(rows => { setResults(rows); setLoading(false); }).catch(() => setLoading(false));
  }
  useEffect(refresh, []);

  async function resetAttempt(a) {
    const label = `${a.student_name} · ${TYPE_META[a.test_type]?.label || a.test_type} · ${a.test_title || ''}`;
    if (!confirm(`Delete this result?\n\n${label}\n\nIt is removed from the student's account too (dashboard, analytics, mock results, result sheets, and the inbox note about it). For a mock section this also lets the student retake it. This cannot be undone.`)) return;
    setResettingId(a.id);
    try {
      await api.resetAttempt(a.id);
      setSelected(prev => { const n = new Set(prev); n.delete(a.id); return n; });
      refresh();
    } catch (err) {
      alert(err.message || 'Could not delete this result.');
    } finally {
      setResettingId(null);
    }
  }

  async function deleteSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} result${ids.length === 1 ? '' : 's'}?\n\nThey are removed from the students' accounts too (dashboard, analytics, mock results, result sheets, inbox notes). For mock sections this also lets the students retake them. This cannot be undone.`)) return;
    try {
      await api.bulkDeleteAttempts(ids);
      setSelected(new Set());
      refresh();
    } catch (err) { alert(err.message || 'Could not delete the selected results.'); }
  }

  const filtered = useMemo(() => {
    return results.filter(a => {
      if (type !== 'all' && a.test_type !== type) return false;
      if (search) {
        const q = search.toLowerCase();
        const hay = `${a.student_name} ${a.student_username} ${a.test_title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [results, type, search]);

  const toggle = id => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allShown = filtered.length > 0 && filtered.every(a => selected.has(a.id));
  const toggleAll = () => setSelected(allShown ? new Set() : new Set(filtered.map(a => a.id)));
  const zeroIds = filtered.filter(a => a.score_total != null && Number(a.score_raw) === 0).map(a => a.id);

  return (
    <div>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Results</div>
          <div className="welcome-sub">Every attempt a student has submitted, newest first — updates as soon as they hit submit.</div>
        </div>
        <button className="btn secondary" onClick={refresh}>Refresh</button>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          <div className="type-tabs">
            <button type="button" className={'type-tab' + (type === 'all' ? ' active' : '')} onClick={() => setType('all')}>All</button>
            {Object.keys(TYPE_META).map(t => (
              <button type="button" key={t} className={'type-tab' + (type === t ? ' active' : '')} onClick={() => setType(t)}>
                <span className="type-tab-icon">{TYPE_META[t].icon}</span>{TYPE_META[t].label}
              </button>
            ))}
          </div>
          <input
            className="input"
            style={{ maxWidth: 260, marginLeft: 'auto' }}
            placeholder="Search student or test…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, fontSize: 13 }}>
          <button type="button" className="btn secondary" style={{ fontSize: 12.5, padding: '5px 12px' }}
            disabled={!zeroIds.length} onClick={() => setSelected(new Set(zeroIds))}>
            Select all 0-score results ({zeroIds.length})
          </button>
          {selected.size > 0 && (
            <>
              <span style={{ color: 'var(--text-muted)' }}>{selected.size} selected</span>
              <button type="button" className="btn danger" style={{ fontSize: 12.5, padding: '5px 12px' }} onClick={deleteSelected}>Delete selected</button>
              <button type="button" className="btn secondary" style={{ fontSize: 12.5, padding: '5px 12px' }} onClick={() => setSelected(new Set())}>Clear</button>
            </>
          )}
        </div>

        <table className="simple-table">
          <thead>
            <tr><th style={{ width: 28 }}><input type="checkbox" checked={allShown} onChange={toggleAll} aria-label="Select all shown" /></th><th>Student</th><th>Test</th><th>Type</th><th>Score</th><th>Band</th><th>Status</th><th>Submitted</th><th></th></tr>
          </thead>
          <tbody>
            {filtered.map(a => {
              const d = a.detail_json || {};
              const canView = a.test_type === 'reading' || a.test_type === 'listening' || a.test_type === 'writing';
              const isOpen = expandedId === a.id;
              return (
                <Fragment key={a.id}>
                  <tr className={isOpen ? 'result-row-open' : ''}>
                    <td><input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} aria-label="Select result" /></td>
                    <td>{a.student_name}</td>
                    <td>{a.test_title || '—'}</td>
                    <td>{TYPE_META[a.test_type]?.icon} {TYPE_META[a.test_type]?.label || a.test_type}</td>
                    <td>{a.score_total != null ? `${a.score_raw}/${a.score_total}` : '—'}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{bandOf(a) ?? '—'}</td>
                    <td>{statusBadge(a)}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{new Date(a.finished_at).toLocaleString()}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {canView && (
                        <button className="btn secondary" style={{ fontSize: 12, padding: '4px 10px', marginRight: 6 }}
                          onClick={() => setExpandedId(isOpen ? null : a.id)}>
                          {isOpen ? 'Hide answers' : 'View answers'}
                        </button>
                      )}
                      <button
                        className="btn danger"
                        style={{ fontSize: 12, padding: '4px 10px' }}
                        disabled={resettingId === a.id}
                        title="Delete this result (also removes it from the student's account)"
                        onClick={() => resetAttempt(a)}
                      >
                        {resettingId === a.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="result-detail-row">
                      <td colSpan={9}>
                        {a.test_type === 'writing' ? (
                          ['part1', 'part2'].map(p => d[p] && (
                            <div key={p} style={{ marginBottom: 12 }}>
                              <strong>{p === 'part1' ? 'Task 1' : 'Task 2'} ({d[p].wordCount} words)</strong>
                              <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.6 }}>{d[p].text}</p>
                            </div>
                          ))
                        ) : (
                          <AnswersTable breakdown={d.breakdown || []} />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!loading && filtered.length === 0 && (
              <tr><td colSpan={9} style={{ color: 'var(--text-muted)' }}>No results yet.</td></tr>
            )}
            {loading && (
              <tr><td colSpan={9} style={{ color: 'var(--text-muted)' }}>Loading…</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
