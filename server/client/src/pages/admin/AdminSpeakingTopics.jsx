import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Search, ClipboardPaste, X, MessageCircle, Presentation, MessagesSquare } from 'lucide-react';
import { api } from '../../api/client';

const PART_META = {
  1: { label: 'Part 1', Icon: MessageCircle, hint: 'A topic (e.g. “Hometown”) with 4–6 short questions.' },
  2: { label: 'Part 2', Icon: Presentation, hint: 'A cue card: “Describe…” plus the “You should say” points.' },
  3: { label: 'Part 3', Icon: MessagesSquare, hint: 'A discussion theme with 4–6 longer questions.' }
};

const lines = s => String(s || '').split('\n').map(x => x.replace(/^\s*(?:[-•*–]|\d+[.)])\s*/, '').trim()).filter(Boolean);

// Bulk paste: topics separated by an empty line; the first line is the title,
// the rest are questions (Parts 1/3) or cue-card points (Part 2).
// In Part 2, lines starting with "?" become rounding-off questions.
function parseBulk(text, part) {
  return String(text || '').split(/\n\s*\n/).map(block => {
    const raw = block.split('\n').map(x => x.trim()).filter(Boolean);
    if (!raw.length) return null;
    const title = raw[0].replace(/^\s*(?:\d+[.)]|#+)\s*/, '');
    let rest = raw.slice(1).filter(l => !/^you should say:?$/i.test(l));
    if (part === 2) {
      const qs = rest.filter(l => l.startsWith('?')).map(l => l.slice(1).trim());
      const cue = lines(rest.filter(l => !l.startsWith('?')).join('\n'));
      return { part, title, cue_points: cue, questions: qs };
    }
    rest = lines(rest.join('\n'));
    return { part, title, questions: rest, cue_points: [] };
  }).filter(Boolean);
}

function TopicForm({ initial, onClose, onSaved }) {
  const [part, setPart] = useState(initial?.part || 1);
  const [title, setTitle] = useState(initial?.title || '');
  const [questions, setQuestions] = useState((initial?.questions || []).join('\n'));
  const [cue, setCue] = useState((initial?.cue_points || []).join('\n'));
  const [published, setPublished] = useState(initial?.published ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    const data = { part, title, questions: lines(questions), cue_points: part === 2 ? lines(cue) : [], published };
    try {
      const t = initial?.id ? await api.adminUpdateSpeakingTopic(initial.id, data) : await api.adminCreateSpeakingTopic(data);
      onSaved(t);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-panel" onClick={e => e.stopPropagation()} onSubmit={save} style={{ maxWidth: 620 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>{initial?.id ? 'Edit topic' : 'New topic'}</h3>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="field"><label>Part</label>
          <div className="segmented">
            {[1, 2, 3].map(p => <button type="button" key={p} className={part === p ? 'active' : ''} onClick={() => setPart(p)}>Part {p}</button>)}
          </div>
          <div className="field-hint">{PART_META[part].hint}</div>
        </div>
        <div className="field"><label>{part === 2 ? 'Cue card task' : 'Topic'}</label>
          <input className="input" required value={title} onChange={e => setTitle(e.target.value)} placeholder={part === 2 ? 'Describe a book you have recently read.' : part === 1 ? 'Hometown' : 'Reading habits'} />
        </div>
        {part === 2 && (
          <div className="field"><label>You should say (one point per line)</label>
            <textarea className="input" rows={4} value={cue} onChange={e => setCue(e.target.value)} placeholder={'what the book was\nwhen you read it\nwhat it was about\nand explain why you liked or disliked it'} />
          </div>
        )}
        <div className="field"><label>{part === 2 ? 'Rounding-off questions (optional, one per line)' : 'Questions (one per line, in order)'}</label>
          <textarea className="input" rows={part === 2 ? 2 : 7} value={questions} onChange={e => setQuestions(e.target.value)}
            placeholder={part === 1 ? 'Where is your hometown?\nWhat do you like most about it?\n…' : part === 3 ? 'Why do some people prefer e-books?\nHow will reading change in the future?\n…' : 'Would you recommend it to others?'} />
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, fontWeight: 600, marginBottom: 14 }}>
          <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} /> Visible to students
        </label>
        {error && <div className="error-text">{error}</div>}
        <div className="row-actions"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Save topic</button></div>
      </form>
    </div>
  );
}

function BulkForm({ onClose, onSaved }) {
  const [part, setPart] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parsed = useMemo(() => parseBulk(text, part), [text, part]);
  const bad = parsed.filter(t => (part !== 2 && !t.questions.length) || (part === 2 && !t.cue_points.length));
  async function save() {
    setBusy(true); setError('');
    try { const r = await api.adminBulkSpeakingTopics(parsed); onSaved(r.added); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: 760 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Paste many topics</h3>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="field"><label>Part</label>
          <div className="segmented">{[1, 2, 3].map(p => <button type="button" key={p} className={part === p ? 'active' : ''} onClick={() => setPart(p)}>Part {p}</button>)}</div>
        </div>
        <div className="field-hint" style={{ marginBottom: 8 }}>
          Separate topics with an empty line. The first line is the {part === 2 ? 'cue card task' : 'topic'}; the next lines are {part === 2 ? 'the “You should say” points (start a line with ? for a rounding-off question)' : 'its questions'}.
        </div>
        <textarea className="input" rows={12} value={text} onChange={e => setText(e.target.value)} style={{ fontSize: 13.5 }}
          placeholder={part === 2
            ? 'Describe a book you have recently read.\nYou should say:\nwhat the book was\nwhen you read it\nwhat it was about\nand explain why you liked it\n? Do you often read books?\n\nDescribe a place you visited…'
            : 'Hometown\nWhere is your hometown?\nWhat do you like about it?\nHas it changed much?\n\nWork or studies\nDo you work or study?\n…'} />
        <div className="card-sub" style={{ margin: '8px 0 12px' }}>
          {parsed.length ? `${parsed.length} topic${parsed.length === 1 ? '' : 's'} found` : 'Nothing to add yet.'}
          {bad.length > 0 && <span style={{ color: 'var(--bad)' }}> · {bad.length} without {part === 2 ? 'cue points' : 'questions'}: {bad.slice(0, 3).map(b => `“${b.title}”`).join(', ')}</span>}
        </div>
        {error && <div className="error-text">{error}</div>}
        <div className="row-actions"><button className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !parsed.length || bad.length > 0} onClick={save}>Add {parsed.length || ''} topics</button></div>
      </div>
    </div>
  );
}

export default function AdminSpeakingTopics() {
  const [rows, setRows] = useState(null);
  const [part, setPart] = useState(1);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => api.adminSpeakingTopics().then(setRows).catch(e => setMsg(e.message));
  useEffect(() => { load(); }, []);

  const counts = useMemo(() => [1, 2, 3].reduce((a, p) => ({ ...a, [p]: (rows || []).filter(r => r.part === p).length }), {}), [rows]);
  const shown = useMemo(() => (rows || []).filter(r => r.part === part && (!q || `${r.title} ${r.questions.join(' ')} ${r.cue_points.join(' ')}`.toLowerCase().includes(q.toLowerCase()))), [rows, part, q]);

  async function remove(t) {
    if (!confirm(`Delete “${t.title}”?`)) return;
    await api.adminDeleteSpeakingTopic(t.id); load();
  }
  async function toggle(t) { await api.adminUpdateSpeakingTopic(t.id, { published: !t.published }); load(); }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Speaking topics</div>
          <div className="section-head-sub">Students get a random topic from these in Speaking → Practice.</div>
        </div>
        <div className="row-actions">
          <button className="btn secondary" onClick={() => setBulk(true)}><ClipboardPaste size={15} /> Paste many</button>
          <button className="btn" onClick={() => setEditing({ part })}><Plus size={15} strokeWidth={2.4} /> New topic</button>
        </div>
      </div>
      {msg && <div className="error-text">{msg}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <div className="seg-tabs">
          {[1, 2, 3].map(p => { const M = PART_META[p]; return (
            <button key={p} className={'seg-tab' + (part === p ? ' active' : '')} onClick={() => setPart(p)}><M.Icon size={14} /> {M.label} <span className="sp-count">{counts[p]}</span></button>
          ); })}
        </div>
        <div className="course-search" style={{ flex: 1, minWidth: 200 }}><Search size={15} /><input className="input" placeholder="Search topics…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {!rows ? <div className="test-item-skeleton" style={{ height: 200 }} /> : shown.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-title">{q ? 'No matches' : `No ${PART_META[part].label} topics yet`}</div>
          <div className="empty-state-sub">Add one with “New topic”, or paste a whole list with “Paste many”.</div>
        </div>
      ) : (
        <div className="sp-admin-list">
          {shown.map(t => (
            <div key={t.id} className={`card compact sp-admin-item${t.published ? '' : ' hidden'}`}>
              <div className="sp-admin-main">
                <div className="sp-admin-title">{t.title}</div>
                {t.cue_points.length > 0 && <ul className="sp-admin-cue">{t.cue_points.map((c, i) => <li key={i}>{c}</li>)}</ul>}
                {t.questions.length > 0 && <ol className="sp-admin-qs">{t.questions.map((c, i) => <li key={i}>{c}</li>)}</ol>}
              </div>
              <div className="row-actions" style={{ alignItems: 'flex-start' }}>
                <button className={`cadm-pill ${t.published ? 'on' : 'off'}`} onClick={() => toggle(t)}>{t.published ? 'Visible' : 'Hidden'}</button>
                <button className="cadm-mini" onClick={() => setEditing(t)} aria-label="Edit"><Pencil size={13} /></button>
                <button className="cadm-mini danger" onClick={() => remove(t)} aria-label="Delete"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <TopicForm initial={editing.id ? editing : { part: editing.part }} onClose={() => setEditing(null)} onSaved={t => { setEditing(null); setPart(t.part); load(); }} />}
      {bulk && <BulkForm onClose={() => setBulk(false)} onSaved={() => { setBulk(false); load(); }} />}
    </div>
  );
}
