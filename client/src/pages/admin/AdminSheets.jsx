import { useEffect, useState } from 'react';
import { api } from '../../api/client';

const EMPTY_ROW = { student_name: '', listening_raw: '', reading_raw: '', writing_band: '', speaking_band: '' };

function todayISO() {
  // Tashkent-local "today" (UTC+5) so the default matches how the server filters CDI attempts.
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}

function publicUrl(token) {
  return `${window.location.origin}/results/${token}`;
}

function secText(sec) {
  if (!sec) return '—';
  if (sec.pending) return 'Pending';
  const b = sec.band != null ? sec.band.toFixed(1) : '—';
  return sec.raw != null ? `${b} (${sec.raw}${sec.total ? '/' + sec.total : ''})` : b;
}

function BundlePicker({ mocks, value, onChange }) {
  if (!mocks.length) return <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>No mock bundles yet — create one under Mock Bundles.</div>;
  const toggle = id => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
      {mocks.map(m => (
        <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={value.includes(m.id)} onChange={() => toggle(m.id)} />
          {m.title}
        </label>
      ))}
    </div>
  );
}

export default function AdminSheets() {
  const [sheets, setSheets] = useState([]);
  const [mocks, setMocks] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null); // { sheet, rows }
  const [create, setCreate] = useState({ title: '', exam_date: todayISO(), mock_ids: [], filter_by_date: false, reading_variant: 'academic' });
  const [row, setRow] = useState(EMPTY_ROW);
  const [bulk, setBulk] = useState('');
  const [editing, setEditing] = useState(null); // paper row being edited
  const [msg, setMsg] = useState('');

  function refreshList() { api.listSheets().then(setSheets); }
  function refreshDetail(id = selectedId) {
    if (!id) return;
    api.getSheet(id).then(setDetail).catch(err => alert(err.message));
  }
  useEffect(() => { refreshList(); api.listMocks().then(setMocks); }, []);
  useEffect(() => { setDetail(null); setMsg(''); refreshDetail(selectedId); /* eslint-disable-next-line */ }, [selectedId]);

  async function createSheet(e) {
    e.preventDefault();
    if (!create.title.trim()) return;
    const s = await api.createSheet({ ...create, exam_date: create.exam_date || null });
    setCreate({ title: '', exam_date: todayISO(), mock_ids: [], filter_by_date: false, reading_variant: 'academic' });
    refreshList();
    setSelectedId(s.id);
  }

  async function copyLink(token) {
    const url = publicUrl(token);
    try { await navigator.clipboard.writeText(url); setMsg('Link copied: ' + url); }
    catch { window.prompt('Copy this link:', url); }
  }

  async function togglePublic() {
    const s = detail.sheet;
    await api.updateSheet(s.id, { is_public: !s.is_public });
    refreshList(); refreshDetail();
  }

  async function updateSetting(patch) {
    await api.updateSheet(detail.sheet.id, patch);
    refreshList(); refreshDetail();
  }

  async function removeSheet() {
    if (!confirm('Delete this result sheet and all paper results typed into it? The public link will stop working. Platform (CDI) attempts are not affected.')) return;
    await api.deleteSheet(detail.sheet.id);
    setSelectedId(null); setDetail(null); refreshList();
  }

  async function addRow(e) {
    e.preventDefault();
    if (!row.student_name.trim()) return;
    try {
      await api.addPaperRows(selectedId, [row]);
      setRow(EMPTY_ROW);
      document.getElementById('paper-name-input')?.focus();
      refreshDetail(); refreshList();
    } catch (err) { alert(err.message); }
  }

  // Each pasted line: Name, listening correct, reading correct, writing band, speaking band (optional).
  // Works with commas or tabs (pasting straight from Excel / Google Sheets gives tabs).
  async function addBulk() {
    const lines = bulk.split('\n').map(l => l.trim()).filter(Boolean);
    const rows = lines.map(l => {
      const parts = l.includes('\t') ? l.split('\t') : l.split(',');
      const [student_name, listening_raw, reading_raw, writing_band, speaking_band] = parts.map(p => (p ?? '').trim());
      return { student_name, listening_raw, reading_raw, writing_band, speaking_band };
    });
    if (!rows.length) return;
    try {
      const r = await api.addPaperRows(selectedId, rows);
      setBulk(''); setMsg(`Added ${r.added} student${r.added === 1 ? '' : 's'}.`);
      refreshDetail(); refreshList();
    } catch (err) { alert(err.message); }
  }

  async function saveEdit() {
    try {
      await api.updatePaperRow(editing.paper_id, editing);
      setEditing(null); refreshDetail();
    } catch (err) { alert(err.message); }
  }

  async function removeRow(r) {
    if (!confirm(`Remove ${r.name} from this sheet?`)) return;
    await api.deletePaperRow(r.paper_id);
    refreshDetail(); refreshList();
  }

  const sheet = detail?.sheet;

  return (
    <div>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Result Sheets</div>
          <div className="welcome-sub">One public results table per test day — CDI students appear automatically, paper students you type in.</div>
        </div>
      </div>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>New result sheet</h3>
          <form onSubmit={createSheet}>
            <div className="field"><label>Title</label>
              <input className="input" value={create.title} onChange={e => setCreate({ ...create, title: e.target.value })} placeholder="e.g. Mock Test — 12 August" /></div>
            <div className="field"><label>Test date (shown on the page)</label>
              <input className="input" type="date" value={create.exam_date} onChange={e => setCreate({ ...create, exam_date: e.target.value })} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, marginTop: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={create.filter_by_date} onChange={e => setCreate({ ...create, filter_by_date: e.target.checked })} />
                Only include CDI students who submitted on this exact day
              </label>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Leave unticked to include everyone who took the ticked bundles, whichever day they submitted.</div></div>
            <div className="field"><label>CDI mock bundles to include (platform students)</label>
              <BundlePicker mocks={mocks} value={create.mock_ids} onChange={ids => setCreate({ ...create, mock_ids: ids })} />
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Tick one or more. Leave empty for a paper-only sheet.</div></div>
            <div className="field"><label>Paper reading type</label>
              <select className="input" value={create.reading_variant} onChange={e => setCreate({ ...create, reading_variant: e.target.value })}>
                <option value="academic">Academic</option>
                <option value="general">General Training</option>
              </select></div>
            <button className="btn">Create sheet</button>
          </form>

          <h3 style={{ marginTop: 22 }}>Your sheets</h3>
          {sheets.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>None yet.</div>}
          {sheets.map(s => (
            <div key={s.id} onClick={() => setSelectedId(s.id)}
              style={{ cursor: 'pointer', padding: '10px 12px', borderRadius: 8, marginBottom: 8, border: '1px solid ' + (s.id === selectedId ? 'var(--accent)' : 'var(--border)') }}>
              <strong>{s.title}</strong>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                {s.exam_date ? String(s.exam_date).slice(0, 10) : 'Any date'} · {s.mock_titles && s.mock_titles.length ? s.mock_titles.join(' + ') : 'No CDI bundle'} · {s.paper_count} paper · {s.is_public ? 'Link on' : 'Link off'}
              </div>
            </div>
          ))}
        </div>

        <div className="card">
          {!sheet && <div style={{ color: 'var(--text-muted)' }}>Select or create a sheet to manage it.</div>}
          {sheet && (
            <>
              <h3 style={{ marginTop: 0 }}>{sheet.title}</h3>

              <div className="field"><label>Public link {sheet.is_public ? '' : '(turned off)'}</label>
                <input className="input" readOnly value={publicUrl(sheet.public_token)} onFocus={e => e.target.select()} />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                <button className="btn" onClick={() => copyLink(sheet.public_token)}>Copy link</button>
                <a className="btn secondary" href={publicUrl(sheet.public_token)} target="_blank" rel="noopener noreferrer">Open</a>
                <button className="btn secondary" onClick={togglePublic}>{sheet.is_public ? 'Turn link off' : 'Turn link on'}</button>
                <button className="btn danger" onClick={removeSheet}>Delete</button>
              </div>
              {msg && <div style={{ fontSize: 12.5, color: 'var(--ok)', wordBreak: 'break-all' }}>{msg}</div>}

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '14px 0' }}>
                <div className="field" style={{ margin: 0, minWidth: 200 }}><label>CDI bundles included</label>
                  <BundlePicker mocks={mocks} value={sheet.mock_ids || []} onChange={ids => updateSetting({ mock_ids: ids })} /></div>
                <div className="field" style={{ margin: 0 }}><label>Date (shown)</label>
                  <input className="input" type="date" value={sheet.exam_date ? String(sheet.exam_date).slice(0, 10) : ''} onChange={e => updateSetting({ exam_date: e.target.value || null })} />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={!!sheet.filter_by_date} disabled={!sheet.exam_date} onChange={e => updateSetting({ filter_by_date: e.target.checked })} />
                    Only that day’s CDI submissions
                  </label></div>
                <div className="field" style={{ margin: 0 }}><label>Paper reading</label>
                  <select className="input" value={sheet.reading_variant} onChange={e => updateSetting({ reading_variant: e.target.value })}>
                    <option value="academic">Academic</option>
                    <option value="general">General</option>
                  </select></div>
              </div>

              <h3>Add a paper student</h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: -6 }}>
                Type how many answers they got right (0–40) for Listening and Reading — the band is worked out automatically. Writing/Speaking are bands (e.g. 6.5).
              </p>
              <form onSubmit={addRow} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div className="field" style={{ margin: 0, flex: '2 1 160px' }}><label>Name</label>
                  <input id="paper-name-input" className="input" value={row.student_name} onChange={e => setRow({ ...row, student_name: e.target.value })} /></div>
                <div className="field" style={{ margin: 0, width: 82 }}><label>Listening /40</label>
                  <input className="input" type="number" min="0" max="40" value={row.listening_raw} onChange={e => setRow({ ...row, listening_raw: e.target.value })} /></div>
                <div className="field" style={{ margin: 0, width: 82 }}><label>Reading /40</label>
                  <input className="input" type="number" min="0" max="40" value={row.reading_raw} onChange={e => setRow({ ...row, reading_raw: e.target.value })} /></div>
                <div className="field" style={{ margin: 0, width: 82 }}><label>Writing</label>
                  <input className="input" type="number" step="0.5" min="0" max="9" value={row.writing_band} onChange={e => setRow({ ...row, writing_band: e.target.value })} /></div>
                <div className="field" style={{ margin: 0, width: 82 }}><label>Speaking</label>
                  <input className="input" type="number" step="0.5" min="0" max="9" value={row.speaking_band} onChange={e => setRow({ ...row, speaking_band: e.target.value })} /></div>
                <button className="btn">Add</button>
              </form>

              <details style={{ marginTop: 14 }}>
                <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 600 }}>Add many at once (paste)</summary>
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  One student per line: <code>Name, Listening, Reading, Writing, Speaking</code> (speaking optional). You can paste straight from Excel / Google Sheets.
                </p>
                <textarea className="input" rows={6} value={bulk} onChange={e => setBulk(e.target.value)}
                  placeholder={'Aziza Karimova, 31, 28, 6.5\nJasur Toshev, 36, 34, 7, 7'} />
                <button className="btn" style={{ marginTop: 8 }} onClick={addBulk}>Add pasted students</button>
              </details>
            </>
          )}
        </div>
      </div>

      {sheet && detail && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3>Results table ({detail.rows.length})</h3>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: -6 }}>
            This is exactly what students see. CDI sections show “Pending” until you grade them in the Writing Queue.
          </p>
          <table className="simple-table">
            <thead><tr><th>Student</th><th>Test</th><th>Listening</th><th>Reading</th><th>Writing</th><th>Speaking</th><th>Overall</th><th></th></tr></thead>
            <tbody>
              {detail.rows.map((r, i) => (
                editing && r.paper_id && editing.paper_id === r.paper_id ? (
                  <tr key={i}>
                    <td><input className="input" value={editing.student_name ?? editing.name} onChange={e => setEditing({ ...editing, student_name: e.target.value })} /></td>
                    <td>Paper</td>
                    <td><input className="input" type="number" min="0" max="40" style={{ width: 70 }} value={editing.listening_raw ?? ''} onChange={e => setEditing({ ...editing, listening_raw: e.target.value })} /></td>
                    <td><input className="input" type="number" min="0" max="40" style={{ width: 70 }} value={editing.reading_raw ?? ''} onChange={e => setEditing({ ...editing, reading_raw: e.target.value })} /></td>
                    <td><input className="input" type="number" step="0.5" min="0" max="9" style={{ width: 70 }} value={editing.writing_band ?? ''} onChange={e => setEditing({ ...editing, writing_band: e.target.value })} /></td>
                    <td><input className="input" type="number" step="0.5" min="0" max="9" style={{ width: 70 }} value={editing.speaking_band ?? ''} onChange={e => setEditing({ ...editing, speaking_band: e.target.value })} /></td>
                    <td>—</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn" style={{ fontSize: 12, padding: '4px 10px' }} onClick={saveEdit}>Save</button>{' '}
                      <button className="btn secondary" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setEditing(null)}>Cancel</button>
                    </td>
                  </tr>
                ) : (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.source === 'cdi' ? 'CDI' : 'Paper'}</td>
                    <td>{secText(r.listening)}</td>
                    <td>{secText(r.reading)}</td>
                    <td>{secText(r.writing)}</td>
                    <td>{secText(r.speaking)}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{r.overall != null ? r.overall.toFixed(1) : '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.paper_id && (
                        <>
                          <button className="btn secondary" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setEditing({ ...r, student_name: r.name })}>Edit</button>{' '}
                          <button className="btn danger" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => removeRow(r)}>Remove</button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              ))}
              {detail.rows.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--text-muted)' }}>No students yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
