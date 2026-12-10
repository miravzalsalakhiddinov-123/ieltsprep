import { Check, X } from 'lucide-react';

// The student's answers next to the right ones: from the finished test, or
// from the last "Check" in the studio. Click a row to jump to the question.
export default function AnswerReview({ review, onlyWrong, setOnlyWrong, showMarks, setShowMarks, onGoto, hideKey = false }) {
  const rows = review.rows;
  const right = rows.filter(r => r.correct).length;
  const parts = [];
  rows.forEach(r => { const p = r.part || 'all'; let g = parts.find(x => x.p === p); if (!g) { g = { p, rows: [] }; parts.push(g); } g.rows.push(r); });
  const fmt = v => Array.isArray(v) ? v.join(' / ') : String(v ?? '').replace(/\|/g, ' / ');
  const partName = p => /^\d+$/.test(String(p)) ? `Part ${p}` : /^part(\d+)$/i.test(p) ? `Part ${p.replace(/\D/g, '')}` : /^(passage|p)(\d+)$/i.test(p) ? `Passage ${p.replace(/\D/g, '')}` : p === 'all' ? 'Questions' : p;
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
      {parts.map(g => {
        const list = onlyWrong ? g.rows.filter(r => !r.correct) : g.rows;
        if (!list.length) return null;
        return (
          <div key={g.p} className="an-review-part">
            <div className="an-review-ph">{partName(g.p)} <small>{g.rows.filter(r => r.correct).length}/{g.rows.length}</small></div>
            {list.map(r => {
              const given = r.answer != null && r.answer !== '';
              return (
                <button key={r.q} className={`an-review-row ${r.correct ? 'ok' : 'bad'}`} onClick={() => onGoto(r.q)} title="Show this question">
                  <span className="an-review-q">{r.q}</span>
                  <span className="an-review-a">
                    <span className={`given${given ? '' : ' none'}`}>{given ? fmt(r.answer) : 'No answer'}</span>
                    {!r.correct && !hideKey && <span className="key">✓ {fmt(r.correctAnswer)}</span>}
                  </span>
                  <span className="an-review-ic">{r.correct ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}</span>
                </button>
              );
            })}
          </div>
        );
      })}
      {onlyWrong && right === rows.length && <p className="an-review-empty">No mistakes — every answer is correct.</p>}
    </div>
  );
}

