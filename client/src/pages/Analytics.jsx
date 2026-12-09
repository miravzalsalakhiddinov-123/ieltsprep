import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { BookOpen, Headphones, PenLine, TrendingUp, TrendingDown, Award, ListChecks, Target, Inbox, ChevronDown, Crosshair } from 'lucide-react';
import { api } from '../api/client';
import { displayBand, isRevealed, roundBand, formatBand } from '../utils/band';

const SECTIONS = ['reading', 'listening', 'writing'];
const SECTION_ICON = { reading: BookOpen, listening: Headphones, writing: PenLine };
// Same section colours as the Practice page tabs, taken from the theme
// tokens so they also read well in dark mode.
const COLOR = { reading: 'var(--accent)', listening: 'var(--accent-2)', writing: 'var(--warn)' };
const COLOR_SOFT = {
  reading: 'var(--accent-soft)',
  listening: 'color-mix(in srgb, var(--accent-2) 15%, transparent)',
  writing: 'var(--warn-soft)'
};

// Colour thresholds for the weak-areas breakdown: green when a skill is
// solidly in hand, yellow when it needs attention, red when it's the
// priority to work on next.
function rateColor(rate) {
  if (rate == null) return 'var(--text-muted)';
  if (rate >= 0.75) return 'var(--ok)';
  if (rate >= 0.5) return 'var(--warn)';
  return 'var(--bad)';
}
function rateSoft(rate) {
  if (rate == null) return 'var(--surface)';
  if (rate >= 0.75) return 'var(--ok-soft)';
  if (rate >= 0.5) return 'var(--warn-soft)';
  return 'var(--bad-soft)';
}

function QuestionTypes({ section, rows, color }) {
  const [order, setOrder] = useState('weakest');
  const practised = (rows || []).filter(r => r.total > 0);
  const shown = useMemo(() => {
    if (!rows) return [];
    if (order === 'ielts') return rows;
    return [...rows].sort((a, b) => (a.rate == null) - (b.rate == null) || (a.rate ?? 0) - (b.rate ?? 0) || b.total - a.total);
  }, [rows, order]);
  // Priorities: practised enough to judge (≥ 4 questions), lowest rate first.
  const focus = practised.filter(r => r.total >= 4 && r.rate < 0.75).sort((a, b) => a.rate - b.rate).slice(0, 3);
  const overall = practised.length ? practised.reduce((a, r) => a + r.correct, 0) / practised.reduce((a, r) => a + r.total, 0) : null;

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="qt-head">
        <div>
          <h3 style={{ margin: 0 }}>Success rate by question type</h3>
          <div className="card-sub" style={{ margin: '4px 0 0' }}>
            How often you answer each {section} question type correctly, across all your {section} tests and practice parts.
          </div>
        </div>
        {practised.length > 0 && (
          <div className="seg-tabs qt-order">
            <button className={'seg-tab' + (order === 'weakest' ? ' active' : '')} onClick={() => setOrder('weakest')}>Weakest first</button>
            <button className={'seg-tab' + (order === 'ielts' ? ' active' : '')} onClick={() => setOrder('ielts')}>All types</button>
          </div>
        )}
      </div>

      {rows === null ? <div className="test-item-skeleton" style={{ height: 160, marginTop: 12 }} /> : practised.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon"><ListChecks size={22} strokeWidth={2} /></div>
          <div className="empty-state-title">No answers yet</div>
          <div className="empty-state-sub">Complete a {section} test or part and your success rate for every question type will show up here.</div>
        </div>
      ) : (
        <>
          <div className="qt-summary">
            <div className="qt-overall" style={{ '--qt-color': color }}>
              <div className="qt-overall-value">{Math.round(overall * 100)}%</div>
              <div className="qt-overall-label">of all {section} questions correct</div>
            </div>
            {focus.length > 0 && (
              <div className="qt-focus">
                <div className="qt-focus-head"><Crosshair size={14} strokeWidth={2.4} /> Practise these next</div>
                <div className="qt-focus-list">
                  {focus.map(f => <span key={f.qtype} className="qt-focus-chip" style={{ color: rateColor(f.rate), background: rateSoft(f.rate) }}>{f.qtype} · {Math.round(f.rate * 100)}%</span>)}
                </div>
              </div>
            )}
          </div>
          <div className="qt-list">
            {shown.map(w => {
              const pct = w.rate == null ? null : Math.round(w.rate * 100);
              const delta = w.recent_rate != null && w.rate != null ? Math.round((w.recent_rate - w.rate) * 100) : 0;
              return (
                <div className={`qt-row${w.total ? '' : ' empty'}`} key={w.qtype}>
                  <div className="qt-label">
                    <span className="qt-name">{w.qtype}</span>
                    <span className="qt-count">{w.total ? `${w.correct}/${w.total} correct · ${w.tests} test${w.tests === 1 ? '' : 's'}` : 'Not practised yet'}</span>
                  </div>
                  <div className="qt-track"><div className="qt-fill" style={{ width: `${pct ?? 0}%`, background: rateColor(w.rate) }} /></div>
                  <div className="qt-pct" style={{ color: rateColor(w.rate), background: rateSoft(w.rate) }}>{pct == null ? '—' : `${pct}%`}</div>
                  <div className="qt-trend" title={Math.abs(delta) >= 10 ? `Your last 10 answers: ${Math.round(w.recent_rate * 100)}%` : ''}>
                    {delta >= 10 ? <TrendingUp size={15} style={{ color: 'var(--ok)' }} /> : delta <= -10 ? <TrendingDown size={15} style={{ color: 'var(--bad)' }} /> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="qt-legend">
            <span><i style={{ background: 'var(--ok)' }} /> 75% and above</span>
            <span><i style={{ background: 'var(--warn)' }} /> 50–74%</span>
            <span><i style={{ background: 'var(--bad)' }} /> below 50%</span>
            <span><TrendingUp size={12} style={{ color: 'var(--ok)' }} /> improving lately</span>
          </div>
        </>
      )}
    </div>
  );
}

export default function Analytics() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const initialSection = params.get('section') || 'reading';
  const attemptParam = params.get('attempt');
  const [section, setSection] = useState(initialSection);
  const [attempts, setAttempts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [weakAreas, setWeakAreas] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    if (attemptParam) {
      api.getAttempt(attemptParam).then(a => { setSelected(a); setSection(a.test_type); });
    }
  }, [attemptParam]);

  useEffect(() => {
    api.myAttempts(section).then(setAttempts);
  }, [section]);

  // Skill-type breakdown — only meaningful for reading/listening, since
  // question types (Note Completion, Matching Headings, etc.) are detected
  // from those tests' own HTML structure. Writing has no equivalent.
  useEffect(() => {
    if (section !== 'reading' && section !== 'listening') { setWeakAreas([]); return; }
    setWeakAreas(null);
    api.weakAreas(section).then(setWeakAreas).catch(() => setWeakAreas([]));
  }, [section]);

  // Reading/listening are marked out of 40 raw questions — charting the raw
  // score is far more meaningful than the 0-9 band, which some test files
  // don't even estimate. Writing (and speaking) stay on the 0-9 band scale.
  const isScored = section === 'reading' || section === 'listening';
  const yDomain = isScored ? [0, 40] : [0, 9];

  // Single-passage (reading) / single-part (listening) practice attempts are
  // not comparable to a full test's score, so they're kept out of the score
  // history graph entirely — only full-test attempts get plotted. Attempts
  // with no linked test row (part_scope null — writing/speaking, or a test
  // that's since been deleted) are treated as full, not partial.
  const isFullAttempt = a => a.part_scope !== 'part';
  const fullAttempts = attempts.filter(isFullAttempt);
  const chartData = fullAttempts.map((a, i) => ({
    name: `#${i + 1}`,
    value: isScored ? (isRevealed(a) ? a.score_raw : null) : displayBand(a),
    date: new Date(a.finished_at).toLocaleDateString()
  }));

  // Tiles show bands (7.0, 7.5 …) for every section. Reading/Listening bands
  // come from each full test's raw score; the average is rounded to the
  // nearest half band, the same way an IELTS overall band is.
  const summary = useMemo(() => {
    const bands = fullAttempts.map(a => displayBand(a)).filter(v => v != null).map(Number);
    const lastFull = [...fullAttempts].reverse().find(a => displayBand(a) != null);
    if (bands.length === 0) return { avg: null, best: null, latest: null, latestScore: null, count: fullAttempts.length };
    return {
      avg: roundBand(bands.reduce((a, b) => a + b, 0) / bands.length),
      best: Math.max(...bands),
      latest: displayBand(lastFull),
      latestScore: isScored && lastFull?.score_raw != null ? `${lastFull.score_raw}/${lastFull.score_total}` : null,
      count: fullAttempts.length
    };
  }, [fullAttempts, isScored]);

  const SectionIcon = SECTION_ICON[section];

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Analytics</div>
          <div className="section-head-sub">Track how your band score has changed over time, and see exactly which skills need the most work.</div>
        </div>
        <div className="seg-tabs" style={{ '--seg-accent': COLOR[section] }}>
          {SECTIONS.map(s => {
            const Icon = SECTION_ICON[s];
            return (
              <button key={s} className={'seg-tab' + (section === s ? ' active' : '')}
                style={section === s ? { color: COLOR[s] } : undefined}
                onClick={() => { setSection(s); setSelected(null); }}>
                <Icon size={15} strokeWidth={2} />{s[0].toUpperCase() + s.slice(1)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="metric-grid">
        <div className="metric-tile" style={{ '--tile-accent': COLOR[section], '--tile-accent-soft': COLOR_SOFT[section] }}>
          <div className="metric-tile-icon"><Target size={18} strokeWidth={2} /></div>
          <div>
            <div className="metric-tile-value">{summary.avg ?? '—'}</div>
            <div className="metric-tile-label">Average band</div>
          </div>
        </div>
        <div className="metric-tile" style={{ '--tile-accent': COLOR[section], '--tile-accent-soft': COLOR_SOFT[section] }}>
          <div className="metric-tile-icon"><Award size={18} strokeWidth={2} /></div>
          <div>
            <div className="metric-tile-value">{summary.best == null ? '—' : formatBand(summary.best)}</div>
            <div className="metric-tile-label">Highest band</div>
          </div>
        </div>
        <div className="metric-tile" style={{ '--tile-accent': COLOR[section], '--tile-accent-soft': COLOR_SOFT[section] }}>
          <div className="metric-tile-icon"><TrendingUp size={18} strokeWidth={2} /></div>
          <div>
            <div className="metric-tile-value">{summary.latest == null ? '—' : formatBand(summary.latest)}</div>
            <div className="metric-tile-label">Most recent{summary.latestScore ? ` · ${summary.latestScore}` : ''}</div>
          </div>
        </div>
        <div className="metric-tile" style={{ '--tile-accent': COLOR[section], '--tile-accent-soft': COLOR_SOFT[section] }}>
          <div className="metric-tile-icon"><ListChecks size={18} strokeWidth={2} /></div>
          <div>
            <div className="metric-tile-value">{summary.count}</div>
            <div className="metric-tile-label">Full tests taken</div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <SectionIcon size={17} strokeWidth={2} color={COLOR[section]} />
          {section[0].toUpperCase() + section.slice(1)} {isScored ? 'score' : 'band'} history
        </h3>
        <div className="card-sub">
          Full tests only — single passage/part practice isn't counted in Analytics.
        </div>
        {chartData.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><TrendingUp size={22} strokeWidth={2} /></div>
            <div className="empty-state-title">No full tests yet</div>
            <div className="empty-state-sub">Complete a full {section} test and your score history will show up here.</div>
          </div>
        ) : (
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--border)" tick={{ fill: 'var(--text-muted)' }} fontSize={12} tickLine={false} />
                <YAxis domain={yDomain} stroke="var(--border)" tick={{ fill: 'var(--text-muted)' }} fontSize={12} allowDecimals={!isScored} tickLine={false} axisLine={false} width={32} />
                <Tooltip labelFormatter={(_, p) => p?.[0]?.payload?.date}
                  formatter={v => [isScored ? `${v}/40` : formatBand(v), isScored ? 'Score' : 'Band']}
                  cursor={{ stroke: 'var(--border)' }} />
                <Line type="monotone" dataKey="value" stroke={COLOR[section]} strokeWidth={2.5}
                  dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--surface)' }} activeDot={{ r: 5 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {(section === 'reading' || section === 'listening') && (
        <QuestionTypes section={section} rows={weakAreas} color={COLOR[section]} />
      )}

      <div className="card">
        <button type="button" className="dropdown-toggle" style={{ marginBottom: historyOpen ? 14 : 0 }} onClick={() => setHistoryOpen(o => !o)}>
          <h3 style={{ margin: 0 }}>Attempt history <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>({fullAttempts.length})</span></h3>
          <ChevronDown size={18} strokeWidth={2.2} className={historyOpen ? 'dropdown-chevron open' : 'dropdown-chevron'} />
        </button>
        {historyOpen && (fullAttempts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><Inbox size={22} strokeWidth={2} /></div>
            <div className="empty-state-title">No attempts yet</div>
            <div className="empty-state-sub">Every full {section} test you complete will show up in this table.</div>
          </div>
        ) : (
          <table className="simple-table">
            <thead><tr><th>#</th><th>Date</th><th>Scope</th><th>Score</th><th>Band</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {fullAttempts.map((a, i) => (
                <tr key={a.id}>
                  <td>{i + 1}</td>
                  <td>{new Date(a.finished_at).toLocaleString()}</td>
                  <td>
                    {a.part_scope === 'part'
                      ? <span className="badge neutral">{section === 'reading' ? `Passage ${a.part_number ?? ''}` : `Part ${a.part_number ?? ''}`}</span>
                      : <span className="badge neutral">Full test</span>}
                  </td>
                  <td>{isRevealed(a) && a.score_raw != null ? `${a.score_raw}/${a.score_total}` : '—'}</td>
                  <td style={{ fontWeight: 700 }}>{formatBand(displayBand(a)) ?? '—'}</td>
                  <td>{a.status === 'pending_review' ? <span className="badge pending">Awaiting review</span> : <span className="badge reviewed">{a.status === 'reviewed' ? 'Reviewed' : 'Completed'}</span>}</td>
                  <td>
                    {a.status === 'pending_review' ? (
                      <button className="btn secondary sm" disabled title="Available once your teacher approves this result">Analyze</button>
                    ) : (
                      <button className="btn secondary sm" onClick={() => navigate(`/practice/${section}/${a.test_id}/review/${a.id}`)}>Analyze</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}
