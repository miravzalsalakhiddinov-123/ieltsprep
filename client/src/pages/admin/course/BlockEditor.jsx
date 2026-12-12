import { useRef, useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, Plus, Upload, Loader2, Pencil } from 'lucide-react';
import { api } from '../../../api/client';
import { assetUrl } from '../../../components/course/Blocks';

export const BLOCK_LABELS = {
  p: 'Paragraph', h3: 'Heading', label: 'Label', list: 'Bullet list', callout: 'Highlight box', examples: 'Examples',
  table: 'Table', image: 'Image', lines: 'Answer lines', divider: 'Divider', exercise: 'Exercise',
  vocab: 'Word list', cuecard: 'Cue card', model: 'Model answer'
};

export function newBlock(type) {
  switch (type) {
    case 'list': return { type, items: [''] };
    case 'callout': return { type, paras: [''] };
    case 'examples': return { type, items: [{ kind: 'good', text: '' }], boxed: false };
    case 'table': return { type, rows: [['', ''], ['', '']], header: true };
    case 'image': return { type, src: '', w: 0, h: 0 };
    case 'lines': return { type, count: 3 };
    case 'divider': return { type };
    case 'vocab': return { type, title: '', items: [{ en: '', tr: '' }] };
    case 'cuecard': return { type, topic: 'Describe …', points: ['You should say:', ''] };
    case 'model': return { type, title: '', parts: [{ label: '', text: '' }] };
    default: return { type, text: '' };
  }
}

const autoRows = (s, min = 2) => Math.max(min, Math.min(16, String(s || '').split('\n').length + 1));

function ImageBlock({ b, set, courseId }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function upload(file) {
    if (!file) return;
    setBusy(true); setErr('');
    try {
      const dims = await new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve({ w: Math.round(img.naturalWidth / 1.45), h: Math.round(img.naturalHeight / 1.45) });
        img.onerror = () => resolve({ w: 0, h: 0 });
        img.src = URL.createObjectURL(file);
      });
      const fd = new FormData(); fd.append('image', file);
      const { name } = await api.adminUploadCourseImage(courseId, fd);
      set({ ...b, src: name, ...dims });
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }
  return (
    <>
      {b.src && <img src={assetUrl(courseId, b.src)} alt="" style={{ maxWidth: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border)', background: '#fff', alignSelf: 'flex-start' }} />}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={e => upload(e.target.files[0])} />
        <button type="button" className="btn secondary sm" onClick={() => input.current.click()} disabled={busy}>{busy ? <Loader2 size={13} className="spin" /> : <Upload size={13} />} {b.src ? 'Replace image' : 'Upload image'}</button>
        <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Caption (optional)" value={b.caption || ''} onChange={e => set({ ...b, caption: e.target.value })} />
      </div>
      {err && <div className="error-text">{err}</div>}
    </>
  );
}

function BlockBody({ b, set, courseId, exercises, onEditExercise }) {
  switch (b.type) {
    case 'p': case 'h3': case 'label':
      return (
        <>
          <textarea className="input" rows={b.type === 'p' ? autoRows(b.text, 3) : 1} value={b.text || ''} onChange={e => set({ ...b, text: e.target.value })} />
          {b.type === 'p' && <div className="hint">Use **bold** and *italic*.</div>}
        </>
      );
    case 'list': {
      const v = (b.items || []).join('\n');
      return (
        <>
          <textarea className="input" rows={autoRows(v, 3)} value={v} onChange={e => set({ ...b, items: e.target.value.split('\n') })} />
          <div className="hint">One bullet per line.</div>
        </>
      );
    }
    case 'callout': {
      const v = (b.paras || []).join('\n\n');
      return (
        <>
          <textarea className="input" rows={autoRows(v, 3)} value={v} onChange={e => set({ ...b, paras: e.target.value.split(/\n\s*\n/) })} />
          <div className="hint">Separate paragraphs with an empty line.</div>
        </>
      );
    }
    case 'examples':
      return (
        <>
          {(b.items || []).map((it, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              <select value={it.kind} onChange={e => { const items = [...b.items]; items[i] = { ...it, kind: e.target.value }; set({ ...b, items }); }} style={{ width: 120 }}>
                <option value="good">✓ Correct</option><option value="bad">✗ Wrong</option><option value="muted">– Weak</option><option value="neutral">• Plain</option>
              </select>
              <textarea className="input" rows={autoRows(it.text, 1)} style={{ flex: 1 }} value={it.text} onChange={e => { const items = [...b.items]; items[i] = { ...it, text: e.target.value }; set({ ...b, items }); }} />
              <button type="button" className="cadm-mini danger" onClick={() => set({ ...b, items: b.items.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <button type="button" className="btn secondary sm" onClick={() => set({ ...b, items: [...(b.items || []), { kind: 'neutral', text: '' }] })}><Plus size={12} /> Example</button>
            <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!b.boxed} onChange={e => set({ ...b, boxed: e.target.checked })} /> Show in a box</label>
          </div>
        </>
      );
    case 'table': {
      const v = (b.rows || []).map(r => r.join(' | ')).join('\n');
      return (
        <>
          <textarea className="input" rows={autoRows(v, 3)} value={v} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12.5 }}
            onChange={e => set({ ...b, rows: e.target.value.split('\n').map(r => r.split('|').map(c => c.trim())) })} />
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <span className="hint">One row per line, cells separated by “|”.</span>
            <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!b.header} onChange={e => set({ ...b, header: e.target.checked })} /> First row is a header</label>
          </div>
        </>
      );
    }
    case 'image':
      return <ImageBlock b={b} set={set} courseId={courseId} />;
    case 'lines':
      return <label style={{ fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>Lines <input className="input" type="number" min={1} max={8} style={{ width: 80 }} value={b.count || 1} onChange={e => set({ ...b, count: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })} /></label>;
    case 'divider':
      return <hr className="cb-divider" style={{ margin: '4px 0' }} />;
    case 'exercise': {
      const ex = exercises?.find(x => x.key === b.ref);
      return ex ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="badge accent">{ex.type}</span>
          <b style={{ flex: 1, minWidth: 0 }}>{ex.title}</b>
          <button type="button" className="btn secondary sm" onClick={() => onEditExercise(ex)}><Pencil size={12} /> Edit exercise & answers</button>
        </div>
      ) : <div className="hint">Exercise “{b.ref}” not found.</div>;
    }
    case 'vocab': {
      const v = (b.items || []).map(it => [it.en, it.tr, it.ex].filter((x, k) => k < 2 || x).join(' | ')).join('\n');
      return (
        <>
          <input className="input" placeholder="Title (optional)" value={b.title || ''} onChange={e => set({ ...b, title: e.target.value })} />
          <textarea className="input" rows={autoRows(v, 4)} value={v} style={{ fontSize: 13 }}
            onChange={e => set({ ...b, items: e.target.value.split('\n').map(r => { const [en = '', tr = '', ex = ''] = r.split('|').map(c => c.trim()); return ex ? { en, tr, ex } : { en, tr }; }) })} />
          <span className="hint">One word per line: english | translation | example (optional). Students can add these words to their flashcards.</span>
        </>
      );
    }
    case 'cuecard': {
      const v = (b.points || []).join('\n');
      return (
        <>
          <input className="input" placeholder="Describe …" value={b.topic || ''} onChange={e => set({ ...b, topic: e.target.value })} />
          <textarea className="input" rows={autoRows(v, 4)} value={v} onChange={e => set({ ...b, points: e.target.value.split('\n') })} />
          <span className="hint">One prompt per line (start with “You should say:”). Students get a 1-minute prep and 2-minute talk timer.</span>
        </>
      );
    }
    case 'model': {
      const v = (b.parts || []).map(p => (p.label ? `${p.label} | ${p.text}` : p.text)).join('\n');
      return (
        <>
          <input className="input" placeholder="Title (optional)" value={b.title || ''} onChange={e => set({ ...b, title: e.target.value })} />
          <textarea className="input" rows={autoRows(v, 5)} value={v} onChange={e => set({ ...b, parts: e.target.value.split('\n').map(r => { const i = r.indexOf('|'); return i > -1 && i < 40 ? { label: r.slice(0, i).trim(), text: r.slice(i + 1).trim() } : { label: '', text: r.trim() }; }) })} />
          <span className="hint">One part per line: label | text (e.g. “C — Connection | Today, I want to talk about…”).</span>
        </>
      );
    }
    default:
      return null;
  }
}

// Edits an array of content blocks. `allow` limits the block types offered.
export default function BlockEditor({ blocks, onChange, courseId, exercises, onEditExercise, onDeleteExercise, allow, compact }) {
  const types = allow || ['p', 'h3', 'label', 'list', 'callout', 'examples', 'table', 'image', 'lines', 'divider', 'vocab', 'cuecard', 'model'];
  const [insertAt, setInsertAt] = useState(null);
  const set = (i, nb) => { const next = [...blocks]; next[i] = nb; onChange(next); };
  const move = (i, d) => { const next = [...blocks]; [next[i], next[i + d]] = [next[i + d], next[i]]; onChange(next); };
  const remove = i => {
    const b = blocks[i];
    if (b.type === 'exercise') { onDeleteExercise?.(b.ref); return; }
    if (b.type !== 'divider' && !confirm('Delete this block?')) return;
    onChange(blocks.filter((_, j) => j !== i));
  };
  const add = (type, at) => { const next = [...blocks]; next.splice(at, 0, newBlock(type)); onChange(next); setInsertAt(null); };

  const AddBar = ({ at }) => (
    <div className="block-add">
      {types.map(t => <button type="button" key={t} className="btn secondary sm" onClick={() => add(t, at)}><Plus size={11} /> {BLOCK_LABELS[t]}</button>)}
      {insertAt !== null && <button type="button" className="btn secondary sm" onClick={() => setInsertAt(null)}>Cancel</button>}
    </div>
  );

  return (
    <div className="block-editor">
      {blocks.map((b, i) => (
        <div key={i}>
          <div className="block-card">
            <div className="block-card-head">
              <span className="block-card-type">{BLOCK_LABELS[b.type] || b.type}</span>
              <button type="button" className="cadm-mini" title="Insert a block below" onClick={() => setInsertAt(insertAt === i ? null : i)}><Plus size={13} /></button>
              <button type="button" className="cadm-mini" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={13} /></button>
              <button type="button" className="cadm-mini" disabled={i === blocks.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={13} /></button>
              <button type="button" className="cadm-mini danger" onClick={() => remove(i)} aria-label="Delete"><Trash2 size={13} /></button>
            </div>
            <div className="block-card-body">
              <BlockBody b={b} set={nb => set(i, nb)} courseId={courseId} exercises={exercises} onEditExercise={onEditExercise} />
            </div>
          </div>
          {insertAt === i && <div style={{ marginTop: 8 }}><AddBar at={i + 1} /></div>}
        </div>
      ))}
      {!compact || blocks.length === 0 ? <AddBar at={blocks.length} /> : (
        <details><summary className="hint" style={{ cursor: 'pointer' }}>Add a block</summary><AddBar at={blocks.length} /></details>
      )}
    </div>
  );
}
