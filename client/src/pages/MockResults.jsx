import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, Trophy, BookOpen, Headphones, PenLine, ArrowLeft, AlertTriangle, Loader2 } from 'lucide-react';
import { api } from '../api/client';
import { roundBand, displayBand, isRevealed, formatBand } from '../utils/band';

const SECTION_ORDER = ['listening', 'reading', 'writing', 'speaking'];
const LABEL = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };
const SECTION_META = {
  listening: { icon: Headphones, color: '#2e9aa6' },
  reading: { icon: BookOpen, color: 'var(--accent)' },
  writing: { icon: PenLine, color: 'var(--warn)' }
};

export default function MockResults() {
  const { mockId } = useParams();
  const navigate = useNavigate();
  const [mock, setMock] = useState(null);
  const [results, setResults] = useState(null); // { listening: attempt|null, reading: ..., writing: ..., speaking: ... }
  const [error, setError] = useState(null);

  function refresh() {
    setError(null);
    Promise.all([api.listMocks(), api.myAttempts()])
      .then(([mocks, attempts]) => {
        const m = mocks.find(x => String(x.id) === String(mockId));
        setMock(m || null);

        // Most recent attempt per section that belongs to this mock.
        const bySection = {};
        attempts
          .filter(a => String(a.mock_id) === String(mockId))
          .forEach(a => {
            const existing = bySection[a.test_type];
            if (!existing || new Date(a.finished_at) > new Date(existing.finished_at)) {
              bySection[a.test_type] = a;
            }
          });
        setResults(bySection);
      })
      .catch(err => {
        console.error('Could not load mock results', err);
        setError(err.message || 'Could not load your results. Check your connection and try again.');
      });
  }

  useEffect(refresh, [mockId]);

  function scoreLine(a) {
    if (!a) return 'Not attempted';
    if (a.status === 'pending_review') return 'Submitted · awaiting review';
    if (a.score_total != null) {
      const band = displayBand(a);
      return `${a.score_raw}/${a.score_total}${band != null ? ` · Band ${formatBand(band)}` : ''}`;
    }
    const band = displayBand(a);
    return band != null ? `Band ${formatBand(band)}` : '—';
  }

  const sectionsTaken = results ? SECTION_ORDER.filter(s => results[s]) : [];
  const anyPending = sectionsTaken.some(s => results[s].status === 'pending_review');
  const allRevealed = sectionsTaken.length > 0 && sectionsTaken.every(s => isRevealed(results[s]));

  const bandValues = results
    ? SECTION_ORDER.map(s => results[s] ? displayBand(results[s]) : null).filter(v => v != null)
    : [];
  const overallBand = allRevealed && bandValues.length ? roundBand(bandValues.reduce((a, b) => a + b, 0) / bandValues.length) : null;

  // A fetch failure (expired session, network blip, server hiccup) must be
  // visible and recoverable — not a page stuck silently showing "…" for
  // every stat forever with no indication anything went wrong.
  if (error) {
    return (
      <div className="main-content" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div className="auth-icon bad"><AlertTriangle size={24} strokeWidth={2} /></div>
          <h3 style={{ marginBottom: 6 }}>Couldn't load your results</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: 18 }}>{error}</p>
          <button className="btn" onClick={refresh}>Try again</button>
        </div>
      </div>
    );
  }

  if (!results) {
    return (
      <div className="main-content" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px', color: 'var(--text-muted)' }}>
          <Loader2 size={20} strokeWidth={2} className="spin" style={{ verticalAlign: -4, marginRight: 8 }} />Loading your results…
        </div>
      </div>
    );
  }

  // While anything is still pending, this page is a submission confirmation
  // only — no scores, no breakdown, nothing that could leak an answer key or
  // an auto-estimate before a teacher has actually looked at it.
  if (anyPending) {
    return (
      <div className="main-content" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="card" style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div className="hub-card-icon" style={{
            '--card-accent': 'var(--ok)', width: 64, height: 64, borderRadius: '50%',
            margin: '0 auto 16px'
          }}>
            <CheckCircle2 size={30} strokeWidth={2} color="var(--ok)" />
          </div>
          <h2 style={{ marginBottom: 6 }}>Thank you!</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 22 }}>
            You've submitted every section of <strong>{mock?.title || 'this mock'}</strong>.
            Your teacher will review your Listening, Reading, and Writing answers and release your
            results together — you'll get a notification in your Inbox for each one as soon as it's approved.
          </p>
          <div className="stat-row" style={{ justifyContent: 'center', marginBottom: 22 }}>
            {SECTION_ORDER.filter(s => s !== 'speaking').map(s => (
              <div className="stat-chip" key={s}>
                <div className="val" style={{ fontSize: 14 }}>{scoreLine(results[s])}</div>
                <div className="lbl">{LABEL[s]}</div>
              </div>
            ))}
          </div>
          <button className="pill-btn" onClick={() => navigate('/dashboard')}>Back to Dashboard</button>
        </div>
      </div>
    );
  }

  return (
    <div className="main-content" style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="section-head">
        <div>
          <div className="section-head-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Trophy size={20} strokeWidth={2} color="var(--warn)" />
            {mock?.title || 'Full mock'} — results
          </div>
          <div className="section-head-sub">Here's how you did across the whole mock.</div>
        </div>
        <button className="btn secondary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={() => navigate('/mock')}>
          <ArrowLeft size={14} strokeWidth={2} /> Back to Mock Center
        </button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Overall</h3>
        <div className="stat-row">
          {SECTION_ORDER.map(s => (
            <div className="stat-chip" key={s}>
              <div className="val" style={{ fontSize: 16 }}>{scoreLine(results[s])}</div>
              <div className="lbl">{LABEL[s]}</div>
            </div>
          ))}
          <div className="stat-chip" style={{ background: 'var(--ok-soft)' }}>
            <div className="val" style={{ color: 'var(--ok)' }}>{overallBand ?? '–'}</div>
            <div className="lbl">Overall band</div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Review a section</h3>
        <p className="card-sub">
          Once your teacher approves a section, you can see your responses alongside the answer key here.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {['listening', 'reading', 'writing'].map(s => {
            const meta = SECTION_META[s];
            const Icon = meta.icon;
            const attempt = results?.[s];
            const canReview = attempt && isRevealed(attempt);
            return (
              <button key={s} className="btn secondary" style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                disabled={!canReview}
                title={!attempt ? 'Not attempted' : !canReview ? 'Available once your teacher approves this result' : undefined}
                onClick={() => canReview && navigate(`/practice/${s}/${attempt.test_id}/review/${attempt.id}`)}>
                <Icon size={14} strokeWidth={2} color={meta.color} /> Review {LABEL[s]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
