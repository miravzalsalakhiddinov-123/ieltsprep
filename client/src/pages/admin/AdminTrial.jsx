import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { Gift, Users, UserPlus, Percent, Eye, Save, Loader2, RotateCcw } from 'lucide-react';
import { api } from '../../api/client';

// Free trial for first-time visitors: how many explore as guests, how many
// sign up, and how much of each section a guest may try before signing up.
const ORDER = ['listening', 'reading', 'writing', 'dictation', 'trainer', 'memory', 'vocab_set', 'vocab_book_words', 'grammar', 'speaking_sim', 'samples', 'course_lessons'];
const LABEL = {
  listening: 'Listening — first N tests of the list', reading: 'Reading — first N tests of the list', writing: 'Writing tasks (submitting needs an account)',
  dictation: 'Listening dictations', trainer: 'L&R Trainer tasks', memory: 'Memory Reading texts',
  vocab_set: 'Vocabulary sets', vocab_book_words: 'Vocabulary book — words (any test)', speaking_sim: 'Speaking simulations', grammar: 'Grammar units',
  samples: 'Sample answers', course_lessons: 'Free lessons per course (also for students without access)'
};

function Tile({ icon: I, value, label, accent }) {
  return (
    <div className="metric-tile" style={accent ? { '--tile-accent': accent, '--tile-accent-soft': `color-mix(in srgb, ${accent} 14%, transparent)` } : undefined}>
      <div className="metric-tile-icon"><I size={19} /></div>
      <div><div className="metric-tile-value">{value}</div><div className="metric-tile-label">{label}</div></div>
    </div>
  );
}

export default function AdminTrial() {
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => api.adminTrial().then(r => { setD(r); setForm({ enabled: r.settings.enabled, limits: { ...r.settings.limits } }); }).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  async function save() {
    setBusy(true); setMsg(''); setError('');
    try { await api.adminSaveTrial(form); setMsg('Saved — new visitors get these limits straight away.'); load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  if (error && !d) return <div className="error-text">{error}</div>;
  if (!d || !form) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  const f = d.funnel;
  const tried30 = f.guests_30 + f.converted_30;
  const rate = tried30 ? Math.round((f.converted_30 / tried30) * 100) : 0;
  const areaRows = d.areas.map(a => ({ name: (LABEL[a.area] || a.area).split(' (')[0], people: a.people, signed: a.converted }));
  const days = d.days.map(x => ({ day: new Date(x.day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), Visitors: x.guests, 'Signed up': x.signups }));
  const dirty = JSON.stringify(form) !== JSON.stringify({ enabled: d.settings.enabled, limits: d.settings.limits });

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title"><Gift size={20} style={{ verticalAlign: -3 }} /> Free Trial</div>
          <div className="section-head-sub">First-time visitors explore the site as guests — a few tests, lessons and words from every section — and are asked to sign up for the rest. Everything a guest did moves into their new account.</div>
        </div>
      </div>

      <div className="metric-grid">
        <Tile icon={Eye} value={f.guests_7 + f.converted_7} label="Visitors tried it (7 days)" />
        <Tile icon={UserPlus} value={f.converted_7} label="Signed up after trying (7 days)" accent="var(--ok)" />
        <Tile icon={Percent} value={`${rate}%`} label="Trial → sign-up (30 days)" accent="var(--accent-2)" />
        <Tile icon={Users} value={f.converted_all} label="Students who came from the trial" accent="var(--warn)" />
      </div>

      <div className="admin-trial-grid">
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Last 14 days</h3>
          <div style={{ height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={days} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <XAxis dataKey="day" tick={{ fontSize: 11 }} interval={1} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Visitors" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Signed up" fill="var(--ok)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>What guests try (30 days)</h3>
          {areaRows.length === 0 ? <p className="card-sub">No guest activity yet.</p> : (
            <table className="simple-table admin-trial-table">
              <thead><tr><th>Section</th><th>Guests</th><th>Then signed up</th></tr></thead>
              <tbody>{areaRows.map(r => <tr key={r.name}><td>{r.name}</td><td>{r.people}</td><td>{r.signed} {r.people ? <small style={{ color: 'var(--text-muted)' }}>({Math.round((r.signed / r.people) * 100)}%)</small> : null}</td></tr>)}</tbody>
            </table>
          )}
          <p className="card-sub" style={{ marginTop: 10 }}>Guests right now: <b>{f.guests_now}</b>. Unused guest sessions are removed after 30 days.</p>
        </div>
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Trial settings</h3>
          <label className="admin-trial-toggle">
            <input type="checkbox" checked={form.enabled} onChange={e => setForm(x => ({ ...x, enabled: e.target.checked }))} />
            <span>{form.enabled ? 'Free trial is on' : 'Free trial is off — visitors must sign up first'}</span>
          </label>
        </div>
        <div className="admin-trial-limits">
          {ORDER.filter(k => k in form.limits).map(k => (
            <label key={k} className="admin-trial-limit">
              <span>{LABEL[k] || k}</span>
              <input className="input" type="number" min={0} max={k === 'vocab_book_words' ? 117 : 50} value={form.limits[k]}
                disabled={!form.enabled}
                onChange={e => setForm(x => ({ ...x, limits: { ...x.limits, [k]: e.target.value === '' ? '' : Number(e.target.value) } }))} />
            </label>
          ))}
        </div>
        <p className="card-sub" style={{ margin: '12px 0' }}>0 means guests can’t open that section at all. Full mock tests, sending Writing/Speaking to the teacher, and course access requests always need an account.</p>
        {error && <div className="error-text">{error}</div>}
        {msg && <div className="auth-success">{msg}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={save} disabled={busy || !dirty}>{busy ? <Loader2 size={15} className="spin" /> : <Save size={15} />} Save</button>
          <button className="btn secondary" onClick={() => setForm(x => ({ ...x, limits: { ...d.defaults.limits } }))}><RotateCcw size={15} /> Defaults</button>
        </div>
      </div>
    </div>
  );
}
