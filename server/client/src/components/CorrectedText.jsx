import { forwardRef } from 'react';
import { MessageSquare, Replace } from 'lucide-react';

export function sortAnnotations(list) {
  return [...(list || [])].sort((a, b) => a.start - b.start);
}

// The essay with corrections shown like tracked changes:
//   fix     → original struck through in red, correction in green
//   comment → highlighted span
// Each mark gets a number that matches the notes list.
// Plain-text runs carry data-start so the studio can map a text selection
// back to character offsets in the original essay.
const CorrectedText = forwardRef(function CorrectedText({ text, annotations, activeId, onPick, className = '' }, ref) {
  const anns = sortAnnotations(annotations);
  const parts = [];
  let pos = 0;
  anns.forEach((a, i) => {
    if (a.start > pos) parts.push(<span key={`t${pos}`} data-start={pos}>{text.slice(pos, a.start)}</span>);
    const original = text.slice(a.start, a.end);
    const n = i + 1;
    const cls = `${a.id === activeId ? ' active' : ''}`;
    if (a.kind === 'fix') {
      parts.push(
        <span key={`a${a.id}`} className={`ct-fix${cls}`} data-ann={a.id} onClick={() => onPick?.(a.id)} title={a.note || undefined}>
          {original && <del>{original}</del>}
          {a.text && <ins>{a.text}</ins>}
          <sup>{n}</sup>
        </span>
      );
    } else {
      parts.push(
        <mark key={`a${a.id}`} className={`ct-comment${cls}`} data-ann={a.id} onClick={() => onPick?.(a.id)} title={a.note || undefined}>
          {original}<sup>{n}</sup>
        </mark>
      );
    }
    pos = Math.max(pos, a.end);
  });
  if (pos < text.length) parts.push(<span key={`t${pos}`} data-start={pos}>{text.slice(pos)}</span>);
  return <div ref={ref} className={`ct-text ${className}`}>{parts}</div>;
});

export default CorrectedText;

// Numbered list of corrections and comments next to the essay.
export function AnnotationList({ text, annotations, activeId, onPick, renderActions, empty }) {
  const anns = sortAnnotations(annotations);
  if (!anns.length) return empty ? <div className="ct-empty">{empty}</div> : null;
  return (
    <ol className="ct-notes">
      {anns.map((a, i) => (
        <li key={a.id} className={`ct-note ${a.kind}${a.id === activeId ? ' active' : ''}`} onClick={() => onPick?.(a.id)}>
          <span className="ct-note-num">{i + 1}</span>
          <div className="ct-note-body">
            <div className="ct-note-kind">
              {a.kind === 'fix' ? <><Replace size={12} strokeWidth={2.4} /> Correction</> : <><MessageSquare size={12} strokeWidth={2.4} /> Comment</>}
            </div>
            {a.kind === 'fix' ? (
              <div className="ct-note-change">
                <del>{text.slice(a.start, a.end) || '(insert)'}</del>
                <span className="ct-arrow">→</span>
                <ins>{a.text || '(remove)'}</ins>
              </div>
            ) : (
              <div className="ct-note-quote">“{text.slice(a.start, a.end)}”</div>
            )}
            {a.note && <div className="ct-note-text">{a.note}</div>}
          </div>
          {renderActions && <div className="ct-note-actions" onClick={e => e.stopPropagation()}>{renderActions(a)}</div>}
        </li>
      ))}
    </ol>
  );
}
