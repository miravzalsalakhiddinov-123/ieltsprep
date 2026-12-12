import { useState } from 'react';
import { Check, X, Tag } from 'lucide-react';

// Why a mark was lost — the student tags each mistake; shown as a summary and in the PDF.
export const MISTAKE_REASONS = [
  { key: 'vocab', label: 'Didn’t know the words' },
  { key: 'paraphrase', label: 'Missed the paraphrase' },
  { key: 'distractor', label: 'Fell for a distractor' },
  { key: 'question', label: 'Misread the question' },
  { key: 'spelling', label: 'Spelling / word form' },
  { key: 'audio', label: 'Missed it in the audio', skill: 'listening' },
  { key: 'time', label: 'No time / guessed' }
];
export const reasonLabel = k => MISTAKE_REASONS.find(r => r.key === k)?.label || k;

// The student's answers next to the right ones: from the finished test, or
// from the last "Check" in the studio. Click a row to jump to the question.
export default function AnswerReview({ review, onlyWrong, setOnlyWrong, showMarks, setShowMarks, onGoto, hideKey = false, partWord = 'Part', reasons, onReason, skill }) {
  const rows = review.rows;
  const [open, setOpen] = useState(null); // question whose reason picker is open
  const right = rows.filter(r => r.correct).length;
  const parts = [];
  rows.forEach(r => { const p = r.part || 'all'; let g = parts.find(x => x.p === p); if (!g) { g = { p, rows: [] }; parts.push(g); } g.rows.push(r); });
  const fmt = v => Array.isArray(v) ? v.join(' / ') : String(v ?? '').replace(/\|/g, ' / ');
  const reasonList = MISTAKE_REASONS.filter(r => !r.skill || r.skill === skill);
  const wrong = rows.filter(r => !r.correct);
  const tagged = onReason ? reasonList.map(r => ({ ...r, n: wrong.filter(w => reasons?.[w.q] === r.key).length })).filter(r => r.n) : [];
  const untagged = onReason ? wrong.filter(w => !reasons?.[w.q]).length : 0;
  const partName = p => /^\d+$/.test(String(p)) ? `${partWord} ${p}` : /^part(\d+)$/i.test(p) ? `Part ${p.replace(/\D/g, '')}` : /^(passage|p)(\d+)$/i.test(p) ? `Passage ${p.replace(/\D/g, '')}` : p === 'all' ? 'Questions' : p;
  return (
    <div className="an-review">
      <div className="an-review-sum">
        <div><b>{right}</b> / {rows.length} correct</div>
        <span className="an-review-src">{review.from === 'test' ? 'Your answers in the test' : 'After your last check'}</span>
      </div>
      <div className="an-review-bar"><span style={{ width: `${(right / Math.max(1, rows.length)) * 100}%` }} /></div>
      <div className="an-review-opts">
        <label><input type="checkbox" checked={showMarks} onChange={e => setShowMarks(e.target.checked)} /> Show ✓ / ✗ on the test</label>
        <label><input type="checkbox" checked={onlyWrong} onChange={e => setOnlyWrong(e.target.checked)} /> Only mistakes ({rows.length - right})</label>
      </div>
      {onReason && wrong.length > 0 && (
        <div className="an-why">
          <div className="an-why-head">Why I lost marks <small>{untagged ? `${untagged} mistake${untagged > 1 ? 's' : ''} not tagged yet` : 'all tagged'}</small></div>
          {tagged.length ? tagged.sort((a, b) => b.n - a.n).map(r => (
            <div key={r.key} className="an-why-row"><span>{r.label}</span><span className="an-why-bar"><span style={{ width: `${(r.n / wrong.length) * 100}%` }} /></span><b>{r.n}</b></div>
          )) : <p className="an-why-hint">Tag each mistake below — the pattern shows what to practise next.</p>}
        </div>
      )}
      {parts.length > 1 && (
        <div className="an-review-parts">
          {parts.map(g => (
            <button key={g.p} onClick={() => onGoto(g.rows[0].q)} title={`Go to ${partName(g.p)}`}>
              {partName(g.p)} <small>{g.rows.filter(r => r.correct).length}/{g.rows.length}</small>
            </button>
          ))}
        </div>
      )}
      {parts.map(g => {
        const list = onlyWrong ? g.rows.filter(r => !r.correct) : g.rows;
        if (!list.length) return null;
        return (
          <div key={g.p} className="an-review-part">
            <div className="an-review-ph">{partName(g.p)} <small>{g.rows.filter(r => r.correct).length}/{g.rows.length}</small></div>
            {list.map(r => {
              const given = r.answer != null && r.answer !== '';
              return (
                <div key={r.q} className="an-review-item">
                  <button className={`an-review-row ${r.correct ? 'ok' : 'bad'}`} onClick={() => onGoto(r.q)} title="Show this question">
                    <span className="an-review-q">{r.q}</span>
                    <span className="an-review-a">
                      <span className={`given${given ? '' : ' none'}`}>{given ? fmt(r.answer) : 'No answer'}</span>
                      {!r.correct && !hideKey && <span className="key">✓ {fmt(r.correctAnswer)}</span>}
                    </span>
                    <span className="an-review-ic">{r.correct ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}</span>
                  </button>
                  {!r.correct && onReason && (open === r.q ? (
                    <div className="an-reasons">
                      {reasonList.map(x => (
                        <button key={x.key} className={reasons?.[r.q] === x.key ? 'on' : ''} onClick={() => { onReason(r.q, x.key); setOpen(null); }}>{x.label}</button>
                      ))}
                    </div>
                  ) : (
                    <button className={`an-reason-tag${reasons?.[r.q] ? ' set' : ''}`} onClick={() => setOpen(r.q)}>
                      <Tag size={11} /> {reasons?.[r.q] ? reasonLabel(reasons[r.q]) : 'Why did I lose this mark?'}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        );
      })}
      {onlyWrong && right === rows.length && <p className="an-review-empty">No mistakes — every answer is correct.</p>}
    </div>
  );
}

