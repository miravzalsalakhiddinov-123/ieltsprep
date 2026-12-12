import { Check, X, Minus } from 'lucide-react';
import { renderInline } from '../../utils/richtext';
import { VocabBlock, CueCard, ModelAnswer } from './RichBlocks';

// Inline text from the course content: **bold**, *italic*, ***bold italic***.
export function Inline({ text, k = '' }) {
  if (!text) return null;
  const t = String(text).replace(/\*\*\*([^*]+)\*\*\*/g, '**$1**');
  return <>{renderInline(t, k)}</>;
}

export function assetUrl(courseId, src) {
  if (!src) return '';
  if (/^(https?:|data:|\/)/.test(src)) return src;
  return `/api/courses/${courseId}/assets/${encodeURIComponent(src)}`;
}

// Renders one course content block with native components (no PDF anywhere).
export function Block({ block: b, courseId, idx = 0, renderExercise, deckTitle }) {
  const k = `b${idx}`;
  switch (b.type) {
    case 'h3':
      return <h3 className="cb-h3"><Inline text={b.text} k={k} /></h3>;
    case 'p':
      return <p className="cb-p"><Inline text={b.text} k={k} /></p>;
    case 'label':
      return <p className="cb-label"><Inline text={b.text} k={k} /></p>;
    case 'list':
      return <ul className="cb-list">{(b.items || []).map((it, i) => <li key={i}><Inline text={it} k={`${k}-${i}`} /></li>)}</ul>;
    case 'callout':
      return (
        <div className="cb-callout">
          {(b.paras || []).map((p, i) => <p key={i}><Inline text={p} k={`${k}-${i}`} /></p>)}
        </div>
      );
    case 'examples':
      return (
        <div className={`cb-examples${b.boxed ? ' boxed' : ''}`}>
          {(b.items || []).map((it, i) => (
            <div key={i} className={`cb-example ${it.kind}`}>
              <span className="cb-example-mark" aria-label={it.kind === 'good' ? 'Correct' : it.kind === 'bad' ? 'Wrong' : ''}>
                {it.kind === 'good' ? <Check size={14} strokeWidth={2.8} /> : it.kind === 'bad' ? <X size={14} strokeWidth={2.8} /> : it.kind === 'muted' ? <Minus size={14} strokeWidth={2.8} /> : null}
              </span>
              <span className="cb-example-text">{it.text}</span>
            </div>
          ))}
        </div>
      );
    case 'table': {
      const rows = b.rows || [];
      const head = b.header ? rows[0] : null;
      const body = b.header ? rows.slice(1) : rows;
      return (
        <div className="cb-table-wrap">
          <table className="cb-table">
            {head && <thead><tr>{head.map((c, i) => <th key={i}><Inline text={c} k={`${k}h${i}`} /></th>)}</tr></thead>}
            <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci}><Inline text={c} k={`${k}-${ri}-${ci}`} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    case 'image':
      return (
        <figure className="cb-figure" style={{ maxWidth: b.w ? Math.min(760, Math.round(b.w * 1.45)) : 760 }}>
          <img src={assetUrl(courseId, b.src)} alt={b.alt || ''} loading="lazy" />
          {b.caption && <figcaption>{b.caption}</figcaption>}
        </figure>
      );
    case 'lines':
      return <div className="cb-lines" aria-hidden="true" style={{ height: Math.min(8, b.count || 1) * 22 }} />;
    case 'divider':
      return <hr className="cb-divider" />;
    case 'exercise':
      return renderExercise ? renderExercise(b.ref, idx) : null;
    case 'vocab':
      return <VocabBlock block={b} deckTitle={deckTitle} />;
    case 'cuecard':
      return <CueCard block={b} />;
    case 'model':
      return <ModelAnswer block={b} />;
    default:
      return null;
  }
}

export default function Blocks({ blocks, courseId, renderExercise, deckTitle }) {
  return (
    <>
      {(blocks || []).map((b, i) => <Block key={i} block={b} idx={i} courseId={courseId} renderExercise={renderExercise} deckTitle={deckTitle} />)}
    </>
  );
}
