import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { api } from '../../api/client';

// Same gap syntax the server uses: [word] or [word|alternative].
function previewSegments(text) {
  const out = [];
  const re = /\[([^\]\n]+)\]/g;
  let last = 0; let m; let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    const alts = m[1].split('|').map(x => x.trim()).filter(Boolean);
    if (alts.length) out.push({ gap: ++n, alts });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: text.slice(last) });
  return { segs: out, count: n };
}

const EMPTY = { title: '', audio_url: '', transcript: '' };

export default function AdminDictations({ tabs }) {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () => api.adminDictations().then(setList).catch(() => setList([]));
  useEffect(() => { refresh(); }, []);

  const preview = useMemo(() => previewSegments(form.transcript), [form.transcript]);

  async function submit(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      if (editingId) await api.updateDictation(editingId, form);
      else await api.createDictation(form);
      setForm(EMPTY); setEditingId(null);
      refresh();
    } catch (err) {
      setError(err.message || 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  function edit(d) {
    setEditingId(d.id);
    setForm({ title: d.title, audio_url: d.audio_url, transcript: d.transcript });
    setError('');
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  async function remove(d) {
    if (!confirm(`Delete "${d.title}"? Students' scores on it are deleted too.`)) return;
    await api.deleteDictation(d.id);
    if (editingId === d.id) { setEditingId(null); setForm(EMPTY); }
    refresh();
  }

  return (
    <div className="grid grid-2">
      <div className="card">
        {tabs}
        <p className="card-sub" style={{ marginTop: 12, marginBottom: 16 }}>
          Upload the recording like a listening test, then paste the full transcript and put every missing word in [square brackets].
          Students type the bracketed words while they listen.
        </p>
        {error && <div className="error-text">{error}</div>}
        <form onSubmit={submit}>
          <div className="field"><label>Title</label>
            <input className="input" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Dictation 1 — Hotel booking" /></div>
          <div className="field"><label>Audio URL (Google Drive link or direct file URL)</label>
            <input className="input" value={form.audio_url} onChange={e => setForm({ ...form, audio_url: e.target.value })} placeholder="https://drive.google.com/file/d/.../view?usp=sharing" />
            <div className="field-hint">Same as listening tests: a Drive share link set to "Anyone with the link", or a direct audio URL.</div>
          </div>
          <div className="field"><label>Transcript with gaps</label>
            <textarea className="input" rows={9} value={form.transcript} onChange={e => setForm({ ...form, transcript: e.target.value })}
              placeholder={'Good morning, I\'d like to book a [double] room for [three] nights.\nThe price is [£85|85 pounds] per night.'} />
            <div className="field-hint">
              <strong>[word]</strong> makes a gap. Accept several spellings with a bar: <strong>[colour|color]</strong>. Capitals and surrounding punctuation are ignored when marking.
            </div>
          </div>
          {form.transcript.trim() && (
            <div className="dict-admin-preview">
              <div className="dict-admin-preview-head">Preview · {preview.count} gap{preview.count === 1 ? '' : 's'}</div>
              <div className="dict-admin-preview-text">
                {preview.segs.map((sg, i) => sg.gap
                  ? <span key={i} className="dict-admin-gap" title={sg.alts.join(' / ')}><b>{sg.gap}</b> {sg.alts[0]}</span>
                  : <span key={i}>{sg.t}</span>)}
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Add dictation'}</button>
            {editingId && <button type="button" className="btn secondary" onClick={() => { setEditingId(null); setForm(EMPTY); setError(''); }}>Cancel</button>}
          </div>
        </form>
      </div>

      <div className="card">
        <h3>All dictations ({list.length})</h3>
        <table className="simple-table">
          <thead><tr><th>Title</th><th>Gaps</th><th>Attempts</th><th></th></tr></thead>
          <tbody>
            {list.map(d => (
              <tr key={d.id}>
                <td style={{ fontWeight: 600, minWidth: 160 }}>{d.title}</td>
                <td>{d.gap_count}</td>
                <td>{d.attempt_count}</td>
                <td><div className="row-actions">
                  <button className="btn secondary sm" onClick={() => edit(d)} aria-label="Edit"><Pencil size={13} strokeWidth={2} /> Edit</button>
                  <button className="btn danger sm" onClick={() => remove(d)} aria-label="Delete"><Trash2 size={13} strokeWidth={2} /></button>
                </div></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>No dictations yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
