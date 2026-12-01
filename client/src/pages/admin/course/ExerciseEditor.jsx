import { useState } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { api } from '../../../api/client';
import BlockEditor from './BlockEditor';

const TYPES = [
  ['short', 'Short answers (auto-marked if you add answers, otherwise checked by a teacher)'],
  ['order', 'Put sentences in order (auto-marked)'],
  ['choice', 'Multiple choice quiz (auto-marked)'],
  ['writing', 'Writing task (corrected in the Correction Studio)']
];

export function emptyExerciseData(type) {
  if (type === 'short') return { intro: [], after: [], items: [{ prompt: [{ type: 'p', text: '' }], inputs: 1, rows: 2, answers: [[]] }] };
  if (type === 'order') return { intro: [], after: [], options: ['', ''], answer_key: [0, 1] };
  if (type === 'choice') return { intro: [], after: [], questions: [{ prompt: '', options: ['', ''], correct: 0 }] };
  return { intro: [], after: [], prompt: [{ type: 'p', text: '' }], task: 'task1', min_words: 150 };
}

const INNER = ['p', 'label', 'list', 'callout', 'examples', 'table', 'image', 'lines'];

function ShortItems({ d, set, courseId }) {
  const items = d.items || [];
  const setItem = (i, it) => { const n = [...items]; n[i] = it; set({ ...d, items: n }); };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {items.map((it, i) => (
        <div key={i} className="block-card">
          <div className="block-card-head">
            <span className="block-card-type">Question {i + 1}</span>
            <button type="button" className="cadm-mini" disabled={i === 0} onClick={() => { const n = [...items]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set({ ...d, items: n }); }}><ArrowUp size={13} /></button>
            <button type="button" className="cadm-mini" disabled={i === items.length - 1} onClick={() => { const n = [...items]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; set({ ...d, items: n }); }}><ArrowDown size={13} /></button>
            <button type="button" className="cadm-mini danger" onClick={() => set({ ...d, items: items.filter((_, j) => j !== i) })}><Trash2 size={13} /></button>
          </div>
          <div className="block-card-body">
            <BlockEditor blocks={it.prompt || []} onChange={prompt => setItem(i, { ...it, prompt })} courseId={courseId} allow={INNER} compact />
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Answer boxes
                <input className="input" type="number" min={1} max={10} style={{ width: 70 }} value={it.inputs || 1}
                  onChange={e => { const n = Math.max(1, Math.min(10, Number(e.target.value) || 1)); setItem(i, { ...it, inputs: n, answers: Array.from({ length: n }, (_, j) => it.answers?.[j] || []) }); }} /></label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Box height (lines)
                <input className="input" type="number" min={1} max={20} style={{ width: 70 }} value={it.rows || 2} onChange={e => setItem(i, { ...it, rows: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} /></label>
            </div>
            <div className="ex-key-grid">
              {Array.from({ length: it.inputs || 1 }, (_, j) => (
                <div className="ex-key-row" key={j}>
                  <span className="n">{(it.inputs || 1) > 1 ? `#${j + 1}` : 'Key'}</span>
                  <input className="input" placeholder="Accepted answers, separated by |  (leave empty for teacher review)" value={(it.answers?.[j] || []).join(' | ')}
                    onChange={e => { const answers = Array.from({ length: it.inputs || 1 }, (_, k) => it.answers?.[k] || []); answers[j] = e.target.value.split('|').map(s => s.trim()); setItem(i, { ...it, answers }); }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
      <button type="button" className="btn secondary sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ ...d, items: [...items, { prompt: [{ type: 'p', text: '' }], inputs: 1, rows: 2, answers: [[]] }] })}><Plus size={12} /> Question</button>
    </div>
  );
}

function OrderEditor({ d, set }) {
  // Edited in the correct order; stored as shuffled-as-written options + key.
  const ordered = (d.answer_key || d.options.map((_, i) => i)).map(i => d.options[i] ?? '');
  const v = ordered.join('\n');
  return (
    <>
      <div className="field-hint" style={{ marginTop: 0 }}>Write the sentences in the <b>correct</b> order, one per line. Students see them in the order below (“Shown to students”).</div>
      <textarea className="input" rows={Math.max(4, ordered.length + 1)} value={v}
        onChange={e => {
          const lines = e.target.value.split('\n');
          // keep the existing display order where possible
          const shown = d.options.length === lines.length ? d.options.map((_, i) => i) : lines.map((_, i) => i);
          const key = (d.answer_key && d.answer_key.length === lines.length) ? d.answer_key : shown;
          const opts = Array(lines.length);
          key.forEach((optIdx, pos) => { opts[optIdx] = lines[pos]; });
          set({ ...d, options: opts.map(s => s ?? ''), answer_key: key });
        }} />
      <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
        <label>Shown to students</label>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5 }}>{d.options.map((o, i) => <li key={i}>{o}</li>)}</ol>
        <button type="button" className="btn secondary sm" style={{ marginTop: 8 }} onClick={() => {
          const n = d.options.length; const perm = Array.from({ length: n }, (_, i) => i);
          for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
          const options = perm.map(p => d.options[p]);
          const inv = Object.fromEntries(perm.map((p, i) => [p, i]));
          set({ ...d, options, answer_key: (d.answer_key || d.options.map((_, i) => i)).map(k => inv[k]) });
        }}>Shuffle</button>
      </div>
    </>
  );
}

function ChoiceEditor({ d, set }) {
  const qs = d.questions || [];
  const setQ = (i, q) => { const n = [...qs]; n[i] = q; set({ ...d, questions: n }); };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {qs.map((q, i) => (
        <div key={i} className="block-card">
          <div className="block-card-head"><span className="block-card-type">Question {i + 1}</span>
            <button type="button" className="cadm-mini danger" onClick={() => set({ ...d, questions: qs.filter((_, j) => j !== i) })}><Trash2 size={13} /></button></div>
          <div className="block-card-body">
            <input className="input" placeholder="Question" value={q.prompt} onChange={e => setQ(i, { ...q, prompt: e.target.value })} />
            {q.options.map((o, oi) => (
              <div key={oi} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="radio" name={`c${i}`} checked={q.correct === oi} onChange={() => setQ(i, { ...q, correct: oi })} title="Correct answer" />
                <input className="input" style={{ flex: 1 }} placeholder={`Option ${oi + 1}`} value={o} onChange={e => { const options = [...q.options]; options[oi] = e.target.value; setQ(i, { ...q, options }); }} />
                <button type="button" className="cadm-mini danger" disabled={q.options.length <= 2} onClick={() => setQ(i, { ...q, options: q.options.filter((_, j) => j !== oi), correct: Math.min(q.correct, q.options.length - 2) })}><Trash2 size={13} /></button>
              </div>
            ))}
            <button type="button" className="btn secondary sm" style={{ alignSelf: 'flex-start' }} onClick={() => setQ(i, { ...q, options: [...q.options, ''] })}><Plus size={12} /> Option</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn secondary sm" style={{ alignSelf: 'flex-start' }} onClick={() => set({ ...d, questions: [...qs, { prompt: '', options: ['', ''], correct: 0 }] })}><Plus size={12} /> Question</button>
    </div>
  );
}

// Modal editor for one exercise. `exercise` is the DB row ({id,type,title,data}) or { lessonId } for a new one.
export default function ExerciseEditor({ exercise, courseId, onClose, onSaved }) {
  const isNew = !exercise.id;
  const [type, setType] = useState(exercise.type || 'short');
  const [title, setTitle] = useState(exercise.title || 'Практика');
  const [d, setD] = useState(() => structuredClone(exercise.data || emptyExerciseData(exercise.type || 'short')));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function changeType(t) {
    if (!isNew) return;
    setType(t);
    setD(prev => ({ ...emptyExerciseData(t), intro: prev.intro || [], after: prev.after || [] }));
  }

  async function save() {
    setBusy(true); setError('');
    try {
      const data = structuredClone(d);
      if (type === 'short') data.items.forEach(it => { it.answers = (it.answers || []).map(a => (a || []).filter(Boolean)); });
      const saved = isNew
        ? await api.adminCreateExercise(exercise.lessonId, { type, title, data })
        : await api.adminUpdateExercise(exercise.id, { type, title, data });
      onSaved(saved);
    } catch (e) { setError(e.message); setBusy(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: 860 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>{isNew ? 'New exercise' : 'Edit exercise'}</h3>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="field"><label>Type</label>
          <select value={type} onChange={e => changeType(e.target.value)} disabled={!isNew}>
            {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field"><label>Title</label><input className="input" value={title} onChange={e => setTitle(e.target.value)} /></div>
        <div className="field"><label>Instructions (before the questions)</label>
          <BlockEditor blocks={d.intro || []} onChange={intro => setD({ ...d, intro })} courseId={courseId} allow={INNER} compact /></div>

        {type === 'short' && <div className="field"><label>Questions & answer key</label><ShortItems d={d} set={setD} courseId={courseId} /></div>}
        {type === 'order' && <div className="field"><label>Sentences</label><OrderEditor d={d} set={setD} /></div>}
        {type === 'choice' && <div className="field"><label>Questions (select the correct option)</label><ChoiceEditor d={d} set={setD} /></div>}
        {type === 'writing' && (
          <>
            <div className="field"><label>Task prompt</label>
              <BlockEditor blocks={d.prompt || []} onChange={prompt => setD({ ...d, prompt })} courseId={courseId} allow={INNER} compact /></div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <div className="field"><label>Assessed as</label>
                <select value={d.task} onChange={e => setD({ ...d, task: e.target.value })}>
                  <option value="task1">Task 1 (TA · CC · LR · GRA)</option><option value="task2">Task 2 (TR · CC · LR · GRA)</option>
                </select></div>
              <div className="field"><label>Minimum words</label>
                <input className="input" type="number" min={0} max={1000} style={{ width: 120 }} value={d.min_words || 0} onChange={e => setD({ ...d, min_words: Number(e.target.value) || 0 })} /></div>
            </div>
          </>
        )}

        <div className="field"><label>Text after the exercise (optional)</label>
          <BlockEditor blocks={d.after || []} onChange={after => setD({ ...d, after })} courseId={courseId} allow={INNER} compact /></div>

        {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
        <div className="row-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="button" className="btn" onClick={save} disabled={busy}>{isNew ? 'Add exercise' : 'Save exercise'}</button>
        </div>
      </div>
    </div>
  );
}
