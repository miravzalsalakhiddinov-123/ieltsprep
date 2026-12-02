import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Search, X, Brain, Eye } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';

const words = s => (String(s || '').match(/\S+/g) || []).length;

function TextForm({ initial, onClose, onSaved }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [level, setLevel] = useState(initial?.level || '');
  const [body, setBody] = useState(initial?.body || '');
  const [published, setPublished] = useState(initial?.published ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const n = words(body);
  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const data = { title, level, body, published };
      const t = initial?.id ? await api.adminUpdateMemoryText(initial.id, data) : await api.adminCreateMemoryText(data);
      onSaved(t);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-panel" onClick={e => e.stopPropagation()} onSubmit={save} style={{ maxWidth: 760 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>{initial?.id ? 'Edit text' : 'New memory reading text'}</h3>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: 1, minWidth: 240 }}><label>Title</label><input className="input" required value={title} onChange={e => setTitle(e.target.value)} placeholder="The history of tea" /></div>
          <div className="field" style={{ width: 140 }}><label>Level (optional)</label><input className="input" value={level} onChange={e => setLevel(e.target.value)} placeholder="B2, Band 6…" maxLength={20} /></div>
        </div>
        <div className="field"><label>Text</label>
          <textarea className="input" rows={14} value={body} onChange={e => setBody(e.target.value)} placeholder="Paste the passage here. Leave an empty line between paragraphs." style={{ fontSize: 14.5, lineHeight: 1.65 }} />
          <div className="field-hint">{n} words{n ? ` · about ${Math.max(1, Math.round(n / 170))} min to read at normal speed` : ''}. Short texts (120–350 words) work best.</div>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, fontWeight: 600, marginBottom: 14 }}>
          <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} /> Visible to students
        </label>
        {error && <div className="error-text">{error}</div>}
        <div className="row-actions"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Save text</button></div>
      </form>
    </div>
  );
}

export default function AdminMemoryTexts() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.adminMemoryTexts().then(setRows).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);
  const shown = useMemo(() => (rows || []).filter(r => !q || `${r.title} ${r.body}`.toLowerCase().includes(q.toLowerCase())), [rows, q]);

  async function remove(t) { if (!confirm(`Delete “${t.title}”?`)) return; await api.adminDeleteMemoryText(t.id); load(); }
  async function toggle(t) { await api.adminUpdateMemoryText(t.id, { published: !t.published }); load(); }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Memory reading</div>
          <div className="section-head-sub">Texts for the reading-memory exercise: students read, the text fades away, then they write what they remember. Shown in Listening & Reading → Reading.</div>
        </div>
        <button className="btn" onClick={() => setEditing({})}><Plus size={15} strokeWidth={2.4} /> New text</button>
      </div>
      {error && <div className="error-text">{error}</div>}
      <div className="course-search" style={{ maxWidth: 420, marginBottom: 14 }}><Search size={15} /><input className="input" placeholder="Search texts…" value={q} onChange={e => setQ(e.target.value)} /></div>
      {!rows ? <div className="test-item-skeleton" style={{ height: 200 }} /> : shown.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-icon"><Brain size={22} /></div>
          <div className="empty-state-title">{q ? 'No matches' : 'No texts yet'}</div>
          <div className="empty-state-sub">Add a passage with “New text”. Students will find it under Reading.</div>
        </div>
      ) : (
        <div className="sp-admin-list">
          {shown.map(t => (
            <div key={t.id} className={`card compact sp-admin-item${t.published ? '' : ' hidden'}`}>
              <div className="sp-admin-main">
                <div className="sp-admin-title">{t.title}{t.level && <span className="badge neutral" style={{ marginLeft: 8 }}>{t.level}</span>}</div>
                <div className="card-sub" style={{ margin: '2px 0 6px' }}>{t.word_count} words</div>
                <div className="mr-admin-preview">{t.body}</div>
              </div>
              <div className="row-actions" style={{ alignItems: 'flex-start' }}>
                <button className={`cadm-pill ${t.published ? 'on' : 'off'}`} onClick={() => toggle(t)}>{t.published ? 'Visible' : 'Hidden'}</button>
                <Link className="cadm-mini" to={`/admin/memory-reading/${t.id}`} title="Try it"><Eye size={13} /></Link>
                <button className="cadm-mini" onClick={() => setEditing(t)} aria-label="Edit"><Pencil size={13} /></button>
                <button className="cadm-mini danger" onClick={() => remove(t)} aria-label="Delete"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <TextForm initial={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}
