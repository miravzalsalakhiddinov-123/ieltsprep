import { useEffect, useState } from 'react';
import { Plus, Trash2, Save, Sparkles, Check } from 'lucide-react';
import { api } from '../../api/client';
import { NAV_GROUPS, CUSTOM_ICONS, buildNav, setNavSettings } from '../../components/navConfig';

const ICON_LABELS = { sparkles: 'Sparkles', book: 'Book', mic: 'Microphone', pen: 'Pen', headphones: 'Headphones', trophy: 'Trophy', users: 'People', calendar: 'Calendar', video: 'Video', message: 'Chat', target: 'Target', layers: 'Layers' };

function Preview({ settings }) {
  const nav = buildNav(settings);
  return (
    <div className="nav-preview">
      <div className="nav-preview-brand"><span className="brand-mark">I</span>IELTS Prep</div>
      {nav.map(g => (
        <div key={g.key} className="nav-preview-group">
          <div className="nav-group-label">{g.label}</div>
          {g.items.map(it => (
            <div key={it.key} className={`nav-preview-item${it.soon ? ' is-soon' : ''}`}>
              <it.icon size={16} strokeWidth={2} /><span className="nav-label">{it.label}</span>{it.soon && <span className="nav-soon">Soon</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function AdminSidebar() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => { api.navSettings().then(setS).catch(e => setMsg(e.message)); }, []);

  const change = fn => { setS(prev => fn(structuredClone(prev))); setDirty(true); setMsg(''); };
  const toggleSoon = key => change(v => { v.soon = v.soon.includes(key) ? v.soon.filter(k => k !== key) : [...v.soon, key]; return v; });
  const addCustom = () => change(v => { v.custom.push({ id: `c${Date.now()}`, label: '', note: '', group: 'learning', icon: 'sparkles' }); return v; });
  const setCustom = (i, patch) => change(v => { v.custom[i] = { ...v.custom[i], ...patch }; return v; });
  const removeCustom = i => change(v => { v.custom.splice(i, 1); return v; });

  async function save() {
    setBusy(true); setMsg('');
    try { const v = await api.saveNavSettings(s); setS(v); setNavSettings(v); setDirty(false); setMsg('Saved — students see the new sidebar now.'); }
    catch (e) { setMsg(e.message); }
    finally { setBusy(false); }
  }

  if (!s) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Student sidebar</div>
          <div className="section-head-sub">Mark sections as “Coming soon”, or add new placeholder sections. Students see a small “Soon” tag and a coming-soon page.</div>
        </div>
        <button className="btn" onClick={save} disabled={busy || !dirty}>{dirty ? <Save size={15} /> : <Check size={15} />} {dirty ? 'Save changes' : 'Saved'}</button>
      </div>
      {msg && <div className={msg.startsWith('Saved') ? 'field-hint' : 'error-text'} style={{ marginBottom: 12, color: msg.startsWith('Saved') ? 'var(--ok)' : undefined }}>{msg}</div>}
      <div className="nav-admin">
        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <h3>Existing sections</h3>
            <div className="card-sub" style={{ margin: '0 0 10px' }}>Switch on “Coming soon” to close a section for students for now. Nothing is deleted.</div>
            {NAV_GROUPS.map(g => (
              <div key={g.key} className="nav-admin-group">
                <div className="nav-group-label">{g.label}</div>
                {g.items.map(it => (
                  <label key={it.key} className={`nav-admin-row${it.key === 'dashboard' ? ' disabled' : ''}`}>
                    <it.icon size={16} strokeWidth={2} />
                    <span className="nav-label">{it.label}</span>
                    {it.key === 'dashboard' ? <span className="card-sub" style={{ margin: 0 }}>always open</span> : (
                      <span className="nav-admin-switch">
                        <input type="checkbox" checked={s.soon.includes(it.key)} onChange={() => toggleSoon(it.key)} />
                        Coming soon
                      </span>
                    )}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="card">
            <h3><Sparkles size={15} style={{ verticalAlign: -2 }} /> New “coming soon” sections</h3>
            <div className="card-sub" style={{ margin: '0 0 10px' }}>Announce something you're preparing — e.g. “Live classes” or “Grammar”. Students can open it to read your note.</div>
            {s.custom.map((c, i) => (
              <div key={c.id} className="nav-custom">
                <div className="nav-custom-row">
                  <input className="input" placeholder="Section name" value={c.label} maxLength={30} onChange={e => setCustom(i, { label: e.target.value })} />
                  <select value={c.group} onChange={e => setCustom(i, { group: e.target.value })}>
                    {NAV_GROUPS.map(g => <option key={g.key} value={g.key}>{g.label}</option>)}
                  </select>
                  <select value={c.icon} onChange={e => setCustom(i, { icon: e.target.value })}>
                    {Object.keys(CUSTOM_ICONS).map(k => <option key={k} value={k}>{ICON_LABELS[k]}</option>)}
                  </select>
                  <button type="button" className="cadm-mini danger" onClick={() => removeCustom(i)} aria-label="Remove"><Trash2 size={13} /></button>
                </div>
                <input className="input" placeholder="Short note for students (optional) — e.g. “Weekly live lessons start in January.”" value={c.note} maxLength={200} onChange={e => setCustom(i, { note: e.target.value })} />
              </div>
            ))}
            {s.custom.length < 8 && <button type="button" className="btn secondary sm" onClick={addCustom}><Plus size={13} /> Add a section</button>}
          </div>
        </div>
        <div className="nav-admin-preview">
          <div className="sv-label">Preview</div>
          <Preview settings={s} />
        </div>
      </div>
    </div>
  );
}
