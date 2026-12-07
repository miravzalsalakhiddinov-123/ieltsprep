import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import AnswersTable from '../../components/AnswersTable';
import { SectionLabel, SectionIcon } from '../../components/SectionIcon';
import { formatBand } from '../../utils/band';

const TYPE_META = {
  reading: { label: 'Reading' },
  listening: { label: 'Listening' },
  writing: { label: 'Writing' },
  speaking: { label: 'Speaking' }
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
                <span className="type-tab-icon"><SectionIcon type={t} size={15} /></span>{TYPE_META[t].label}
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
          <button type="button" className="btn secondary sm"
            disabled={!zeroIds.length} onClick={() => setSelected(new Set(zeroIds))}>
            Select all 0-score results ({zeroIds.length})
          </button>
          {selected.size > 0 && (
            <>
              <span style={{ color: 'var(--text-muted)' }}>{selected.size} selected</span>
              <button type="button" className="btn danger sm" onClick={deleteSelected}>Delete selected</button>
              <button type="button" className="btn secondary sm" onClick={() => setSelected(new Set())}>Clear</button>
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
                    <td>{a.test_title || '—'}<IntegrityBadges i={d.integrity} /></td>
                    <td><SectionLabel type={a.test_type} label={TYPE_META[a.test_type]?.label} /></td>
                    <td>{a.score_total != null && a.score_raw != null ? `${a.score_raw}/${a.score_total}` : '—'}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{formatBand(bandOf(a)) ?? '—'}</td>
                    <td>{statusBadge(a)}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{new Date(a.finished_at).toLocaleString()}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {canView && (
                        <button className="btn secondary sm" style={{ marginRight: 6 }}
                          onClick={() => setExpandedId(isOpen ? null : a.id)}>
                          {isOpen ? 'Hide answers' : 'View answers'}
                        </button>
                      )}
                      <button
                        className="btn danger sm"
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
                          <>
                            <IntegrityTimeline i={d.integrity} />
                            <AnswersTable breakdown={d.breakdown || []} />
                          </>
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

// How the student behaved during the test: tab switches in practice (no
// auto-submit there), screenshot / copy / paste / print attempts, and
// auto-submits in mocks.
const mins = x => x >= 60 ? `${Math.floor(x / 60)} min${x % 60 ? ` ${x % 60} s` : ''}` : `${x} s`;
function IntegrityBadges({ i }) {
  if (!i) return null;
  const out = [];
  if (i.tab_switches > 0) out.push(<span key="t" className="integ warn" title={`Away from the test for ${mins(i.away_seconds || 0)} in total`}>Left the test {i.tab_switches}×{i.away_seconds ? ` · ${mins(i.away_seconds)}` : ''}</span>);
  if (i.screenshot_attempts > 0) out.push(<span key="s" className="integ bad">Screenshot{i.screenshot_attempts > 1 ? ` ×${i.screenshot_attempts}` : ''}</span>);
  if (i.copy_attempts > 0) out.push(<span key="c" className="integ bad">Copied text ×{i.copy_attempts}</span>);
  if (i.paste_count > 0) out.push(<span key="p" className="integ warn">Pasted ×{i.paste_count}</span>);
  if (i.print_attempts > 0) out.push(<span key="pr" className="integ bad">Tried to print</span>);
  if (i.auto_submitted) out.push(<span key="a" className="integ bad" title={i.auto_submitted}>Auto-submitted</span>);
  if (!out.length && i.mode) out.push(<span key="ok" className="integ ok">No issues</span>);
  return out.length ? <div className="integ-row">{out}</div> : null;
}

const EVENT_TEXT = {
  left: e => `Left the test (${e.how === 'tab' ? 'another tab / minimised' : 'another window or app'})${e.secs ? ` for ${mins(e.secs)}` : ''}`,
  screenshot: e => `Screenshot attempt — ${e.how || 'shortcut'}`,
  copy: e => `Copied${e.how === 'drag' ? ' (dragged)' : ''}: “${e.text || ''}${(e.text || '').length >= 80 ? '…' : ''}”`,
  paste: e => `Pasted into an answer: “${e.text || ''}${(e.text || '').length >= 60 ? '…' : ''}”`,
  print: () => 'Tried to print the test',
  auto_submit: e => `Test auto-submitted: ${e.reason || ''}`
};
function IntegrityTimeline({ i }) {
  const ev = (i && i.events) || [];
  if (!ev.length) return null;
  const clock = x => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
  return (
    <div className="integ-timeline">
      <strong>Activity during the test</strong>
      <ul>
        {ev.map((e, k) => (
          <li key={k} className={`ev-${e.type}`}><span className="ev-at">{clock(e.at || 0)}</span>{(EVENT_TEXT[e.type] || (() => e.type))(e)}</li>
        ))}
      </ul>
    </div>
  );
}
