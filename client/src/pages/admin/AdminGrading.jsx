import { useEffect, useState, useCallback } from 'react';
import { ArrowLeft, CheckCircle2, MousePointerClick, PenSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { SectionIcon } from '../../components/SectionIcon';
import { formatBand } from '../../utils/band';
import { api } from '../../api/client';
import AnswersTable from '../../components/AnswersTable';


const isDesktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1001px)').matches;

export default function AdminGrading() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState([]);
  const [open, setOpen] = useState(null);
  const [band, setBand] = useState('');
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const openAttempt = useCallback((a) => {
    setOpen(a);
    // Reading/listening already have a solid auto-estimate from the answer
    // key, so pre-fill it — the teacher just confirms or adjusts it instead
    // of typing from scratch. Writing has no reliable auto-estimate, so it
    // starts blank.
    setBand(a && a.test_type !== 'writing' && a.band_estimate != null ? String(a.band_estimate) : '');
    setFeedback('');
  }, []);

  useEffect(() => {
    api.pendingQueue().then(q => {
      setQueue(q);
      setLoaded(true);
      // On desktop the review panel sits next to the list, so start with the
      // first item already open — one click (Approve) instead of two.
      if (q.length && isDesktop()) openAttempt(q[0]);
    });
  }, [openAttempt]);

  async function submitGrade() {
    if (!open || saving) return;
    if (!band) return alert('Enter a band score');
    setSaving(true);
    try {
      await api.gradeAttempt(open.id, Number(band), feedback);
      // Remove the approved item locally and jump straight to the next one,
      // so there is no scrolling back up / re-picking from the list.
      const idx = queue.findIndex(x => x.id === open.id);
      const rest = queue.filter(x => x.id !== open.id);
      setQueue(rest);
      const next = rest[Math.min(idx, rest.length - 1)];
      if (next && isDesktop()) openAttempt(next); else setOpen(null);
    } catch (e) {
      alert(e.message || 'Could not save the grade');
    } finally {
      setSaving(false);
    }
  }

  // Ctrl/Cmd+Enter approves, Esc closes the panel (handy on mobile/overlay).
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); submitGrade(); }
      else if (e.key === 'Escape' && !isDesktop()) setOpen(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Lock page scroll behind the mobile overlay.
  useEffect(() => {
    if (!open || isDesktop()) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  // detail_json comes back from the API already parsed (Postgres JSONB is
  // auto-parsed by the pg driver) — it's an object already, not a string.
  // Calling JSON.parse on it threw and crashed this whole page before.
  const detail = open?.detail_json || null;
  const isWriting = open?.test_type === 'writing';
  const breakdown = detail?.breakdown || [];
  const isScored = open?.test_type === 'reading' || open?.test_type === 'listening';

  return (
    <div className="review-page">
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Review Queue</div>
          <div className="welcome-sub">Approve Reading, Listening, and Writing results before students can see them.</div>
        </div>
      </div>

      <div className="review-layout">
        <div className="card review-queue">
          <h3>Pending review ({queue.length})</h3>
          <div className="test-list">
            {queue.map(a => (
              <div className={`test-item${open?.id === a.id ? ' selected' : ''}`} key={a.id} onClick={() => openAttempt(a)}>
                <div>
                  <div className="icon-text" style={{ fontWeight: 600 }}><SectionIcon type={a.test_type} style={{ color: 'var(--text-muted)' }} /> {a.student_name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{a.test_title} · {new Date(a.finished_at).toLocaleString()}</div>
                </div>
                <span className="badge pending">
                  {a.score_total != null && a.score_raw != null ? `${a.score_raw}/${a.score_total} · ` : ''}Auto-est. {formatBand(a.band_estimate) ?? '—'}
                </span>
              </div>
            ))}
            {loaded && queue.length === 0 && (
              <div className="empty-state" style={{ padding: '36px 12px' }}>
                <div className="empty-state-icon"><CheckCircle2 size={22} strokeWidth={2} /></div>
                <div className="empty-state-title">All caught up</div>
                <div className="empty-state-sub">Nothing to review right now.</div>
              </div>
            )}
          </div>
        </div>

        {open ? (
          <div className="card review-panel">
            <div className="review-panel-head">
              <button className="btn secondary review-back" onClick={() => setOpen(null)}><ArrowLeft size={14} strokeWidth={2.2} /> Back</button>
              <h3 className="icon-text" style={{ gap: 8 }}><SectionIcon type={open.test_type} size={17} style={{ color: 'var(--accent)' }} /> {open.student_name}'s {isWriting ? 'essay' : open.test_type}</h3>
            </div>

            <div className="review-panel-body">
              {isWriting && (
                <div className="notice-card card" style={{ marginBottom: 14, boxShadow: 'none' }}>
                  <PenSquare size={16} strokeWidth={2} className="notice-card-icon" />
                  <div style={{ flex: 1 }}>
                    Want to mark up this essay with corrections, criterion bands and voice feedback?
                    <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => navigate(`/admin/studio/${open.id}`)}>Open in Correction Studio</button></div>
                  </div>
                </div>
              )}
              {isWriting && ['part1', 'part2'].map(p => detail?.[p] && (
                <div key={p} style={{ marginBottom: 14 }}>
                  <strong>{p === 'part1' ? 'Task 1' : 'Task 2'} ({detail[p].wordCount} words)</strong>
                  <p style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.6 }}>{detail[p].text}</p>
                </div>
              ))}

              {isScored && (
                <div style={{ marginBottom: 14 }}>
                  <p style={{ marginBottom: 4 }}>Raw score: <strong>{open.score_raw}/{open.score_total}</strong></p>
                  <p style={{ marginBottom: 10, color: 'var(--text-muted)', fontSize: 13 }}>
                    Auto-estimated band: <strong>{formatBand(open.band_estimate) ?? '—'}</strong> (from the answer key — adjust below if needed)
                  </p>
                  <AnswersTable breakdown={breakdown} />
                </div>
              )}

              <div className="field"><label>Feedback (sent to the student's inbox)</label>
                <textarea className="input" rows={4} value={feedback} onChange={e => setFeedback(e.target.value)}
                  placeholder={isWriting ? "e.g. Strong task response, but watch article usage in paragraph 2..." : "Optional note to the student"} /></div>
            </div>

            {/* Always visible: band + approve are pinned to the bottom of the panel */}
            <div className="review-actions">
              <div className="review-band">
                <label htmlFor="band-input">Final band</label>
                <input id="band-input" className="input" type="number" step="0.5" min="0" max="9" value={band} onChange={e => setBand(e.target.value)} />
              </div>
              <button className="btn ok" onClick={submitGrade} disabled={saving}>
                {saving ? 'Saving…' : 'Approve & next'}
              </button>
              <span className="review-hint">Ctrl+Enter</span>
            </div>
          </div>
        ) : (
          <div className="card review-empty">
            <div className="empty-state" style={{ padding: 0 }}>
              <div className="empty-state-icon"><MousePointerClick size={22} strokeWidth={2} /></div>
              <div className="empty-state-sub">Select a result from the list to review it.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
