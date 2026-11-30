import { Check, X } from 'lucide-react';
import { useState } from 'react';

const fmt = v => v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));

// Question-by-question table: what the student answered vs the correct answer.
// `breakdown` is attempt.detail_json.breakdown.
export default function AnswersTable({ breakdown = [] }) {
  const [wrongOnly, setWrongOnly] = useState(false);
  if (!breakdown.length) {
    return <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No per-question answers were saved for this attempt.</div>;
  }
  return (
    <>
      <div className="answers-head">
        <strong>Student's answers</strong>
        <label className="answers-filter">
          <input type="checkbox" checked={wrongOnly} onChange={e => setWrongOnly(e.target.checked)} /> Wrong / blank only
        </label>
      </div>
      <table className="answers-table">
        <thead><tr><th>Q</th><th>Student answered</th><th>Correct answer</th><th></th></tr></thead>
        <tbody>
          {breakdown.filter(r => !wrongOnly || !r.correct).map(row => (
            <tr key={`${row.part}-${row.q}`} className={row.correct ? 'ok' : 'bad'}>
              <td>{row.q}{row.part ? <span className="answers-part"> {row.part}</span> : null}</td>
              <td>{fmt(row.answer) || <em className="answers-blank">blank</em>}</td>
              <td>{fmt(row.correctAnswer) || '—'}</td>
              <td className={row.correct ? 'answers-mark ok' : 'answers-mark bad'} aria-label={row.correct ? 'Correct' : 'Wrong'}>
                {row.correct ? <Check size={15} strokeWidth={2.6} /> : <X size={15} strokeWidth={2.6} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
