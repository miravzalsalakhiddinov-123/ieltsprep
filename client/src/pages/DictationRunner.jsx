import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AudioLines, CheckCircle2, RotateCcw, ArrowLeft, Loader2, Check, X } from 'lucide-react';
import { api } from '../api/client';
import AudioPlayer from '../components/AudioPlayer';

// Listening Dictation: the recording plays with full controls (replay as
// often as you like), the transcript shows with gaps, the student types the
// missing words. Marking happens on the server, so the answers are never in
// the page before "Check answers".
export default function DictationRunner() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const inputs = useRef([]);
  const draftKey = `dictationDraft_${id}`;

  useEffect(() => {
    setD(null); setResult(null);
    api.getDictation(id).then(data => {
      setD(data);
      let saved = [];
      try { saved = JSON.parse(sessionStorage.getItem(draftKey) || '[]'); } catch (_) { /* ignore */ }
      setAnswers(Array.from({ length: data.gap_count }, (_, i) => saved[i] || ''));
    }).catch(err => setError(err.message || 'Could not load this dictation.'));
  }, [id]);

  function setAnswer(i, v) {
    setAnswers(prev => {
      const next = prev.slice(); next[i] = v;
      try { sessionStorage.setItem(draftKey, JSON.stringify(next)); } catch (_) { /* ignore */ }
      return next;
    });
  }

  async function check() {
    setChecking(true);
    try {
      const r = await api.checkDictation(id, answers);
      setResult(r);
      try { sessionStorage.removeItem(draftKey); } catch (_) { /* ignore */ }
      window.scrollTo?.(0, 0);
    } catch (err) {
      setError(err.message || 'Could not check your answers.');
    } finally {
      setChecking(false);
    }
  }

  function retry() {
    setResult(null);
    setAnswers(a => a.map(() => ''));
    setTimeout(() => inputs.current[0]?.focus(), 0);
  }

  function onKey(e, i) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const next = inputs.current[i + 1];
      if (next) next.focus();
      else if (!result) check();
    }
  }

  const exit = () => navigate('/practice?skill=dictation');

  if (error && !d) {
    return (
      <div className="fullscreen-runner">
        <div className="runner-topbar"><div className="runner-title">Dictation</div><div className="runner-actions"><button className="btn secondary" onClick={exit}>Exit</button></div></div>
        <div className="ready-gate"><div className="card ready-gate-card"><p style={{ margin: 0 }}>{error}</p></div></div>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="fullscreen-runner">
        <div className="runner-topbar"><div className="runner-title">Loading…</div></div>
        <div className="ready-gate"><Loader2 size={22} className="spin" style={{ color: 'var(--text-muted)' }} /></div>
      </div>
    );
  }

  const filled = answers.filter(a => a.trim()).length;
  const pct = result ? Math.round((result.score_raw / Math.max(1, result.score_total)) * 100) : 0;

  return (
    <div className="fullscreen-runner">
      <div className="runner-topbar">
        <div className="runner-title icon-text"><AudioLines size={16} strokeWidth={2.2} style={{ color: 'var(--ok)' }} /> {d.title}</div>
        <div className="runner-actions">
          {!result && <span className="dict-progress">{filled}/{d.gap_count} filled</span>}
          <button className="btn secondary" onClick={exit}>Exit</button>
        </div>
      </div>

      <div className="audio-bar">
        <span className="audio-label">Recording</span>
        <AudioPlayer src={d.audio_src} label="Recording" controls />
      </div>

      <div className="dict-body">
        <div className="dict-wrap">
          {result && (
            <div className={`dict-score ${pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'low'}`}>
              <div>
                <div className="dict-score-value">{result.score_raw}/{result.score_total}</div>
                <div className="dict-score-label">{pct}% correct{pct === 100 ? ' — perfect!' : ''}</div>
              </div>
              <div className="dict-score-actions">
                <button className="btn secondary" onClick={exit}><ArrowLeft size={14} strokeWidth={2.2} /> All dictations</button>
                <button className="btn" onClick={retry}><RotateCcw size={14} strokeWidth={2.2} /> Try again</button>
              </div>
            </div>
          )}

          {!result && (
            <p className="dict-hint">Play the recording and type the missing words. Press <kbd>Enter</kbd> to jump to the next gap. Spelling counts; capitals don't.</p>
          )}

          <div className="dict-text">
            {d.segments.map((seg, k) => {
              if (seg.gap == null) return <span key={k}>{seg.t}</span>;
              const i = seg.gap;
              const r = result?.results?.[i];
              const width = `${Math.max(5, Math.min(22, (seg.len || 6) + 3))}ch`;
              return (
                <span key={k} className={`dict-gap${r ? (r.correct ? ' ok' : ' bad') : ''}`}>
                  <span className="dict-gap-num">{i + 1}</span>
                  <input
                    ref={el => { inputs.current[i] = el; }}
                    className="dict-input"
                    style={{ width }}
                    value={answers[i] || ''}
                    onChange={e => setAnswer(i, e.target.value)}
                    onKeyDown={e => onKey(e, i)}
                    disabled={!!result}
                    autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                    aria-label={`Gap ${i + 1}`}
                  />
                  {r && (r.correct
                    ? <Check size={14} strokeWidth={2.8} className="dict-mark" />
                    : <><X size={14} strokeWidth={2.8} className="dict-mark" /><span className="dict-correct">{r.expected}</span></>)}
                </span>
              );
            })}
          </div>

          {!result && (
            <div className="dict-actions">
              {error && <div className="error-text" style={{ margin: 0 }}>{error}</div>}
              <button className="btn" onClick={check} disabled={checking}>
                {checking ? <><Loader2 size={14} className="spin" /> Checking…</> : <><CheckCircle2 size={15} strokeWidth={2.2} /> Check answers</>}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
