import { useEffect, useMemo, useState } from 'react';
import { UserPlus, Users, Sparkles, Search } from 'lucide-react';
import { api } from '../../api/client';

const DAY = 86400000;
function ago(d) {
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), days = Math.floor(h / 24);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (h < 24) return `${h} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
import { useAuth } from '../../context/AuthContext';
export default function AdminStudents() {
  const { user } = useAuth();
  const isOwner = user?.role === 'admin';
  const [assistants, setAssistants] = useState([]);
  const [aForm, setAForm] = useState({ name: '', username: '', password: '' });
  const [aError, setAError] = useState('');
  function refreshAssistants() { if (isOwner) api.listAssistants().then(setAssistants).catch(() => {}); }
  useEffect(refreshAssistants, [isOwner]);
  async function createAssistant(e) {
    e.preventDefault(); setAError('');
    try { await api.createAssistant(aForm); setAForm({ name: '', username: '', password: '' }); refreshAssistants(); }
    catch (err) { setAError(err.message); }
  }
  async function resetAssistantPw(id) {
    const pw = prompt('New password for this assistant (min 8 characters):');
    if (!pw) return;
    try { await api.resetAssistantPassword(id, pw); alert('Password updated.'); } catch (err) { alert(err.message); }
  }
  async function removeAssistant(id) {
    if (!confirm('Delete this assistant account? They will no longer be able to log in.')) return;
    await api.deleteAssistant(id); refreshAssistants();
  }

  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({ name: '', username: '', password: '' });
  const [error, setError] = useState('');
  const [since, setSince] = useState(null);       // students who joined after this are "new"
  const [sort, setSort] = useState('newest');
  const [q, setQ] = useState('');
  function refresh() { api.listStudents().then(setStudents); }
  useEffect(refresh, []);
  // opening this page marks everyone as seen (the sidebar badge clears),
  // but the ones that were new stay highlighted while you're here
  useEffect(() => {
    api.markStudentsSeen().then(r => { setSince(new Date(r.previous)); window.dispatchEvent(new Event('students-seen')); }).catch(() => setSince(new Date(Date.now() - 7 * DAY)));
  }, []);

  const isNew = st => since && new Date(st.created_at) > since;
  const stats = useMemo(() => {
    const now = Date.now(), today = new Date(); today.setHours(0, 0, 0, 0);
    const t = st => new Date(st.created_at).getTime();
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const end = now - i * 7 * DAY, start = end - 7 * DAY;
      return { n: students.filter(st => t(st) > start && t(st) <= end).length, label: i === 0 ? 'this week' : `${i} week${i > 1 ? 's' : ''} ago` };
    }).reverse();
    return {
      total: students.length,
      today: students.filter(st => t(st) >= today.getTime()).length,
      week: students.filter(st => t(st) > now - 7 * DAY).length,
      month: students.filter(st => t(st) > now - 30 * DAY).length,
      weeks, max: Math.max(1, ...weeks.map(w => w.n))
    };
  }, [students]);
  const newOnes = useMemo(() => students.filter(isNew).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)), [students, since]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = students.filter(st => !term || [st.name, st.username, st.email].some(v => String(v || '').toLowerCase().includes(term)));
    return list.sort(sort === 'newest' ? (a, b) => new Date(b.created_at) - new Date(a.created_at) : (a, b) => a.name.localeCompare(b.name));
  }, [students, q, sort]);
  async function createStudent(e) {
    e.preventDefault();
    setError('');
    try {
      await api.createStudent(form);
      setForm({ name: '', username: '', password: '' });
      refresh();
    } catch (err) { setError(err.message); }
  }
  async function resetPassword(id) {
    const pw = prompt('New password for this student:');
    if (!pw) return;
    await api.resetStudentPassword(id, pw);
    alert('Password updated.');
  }
  async function remove(id) {
    if (!confirm('Delete this student account? This cannot be undone.')) return;
    await api.deleteStudent(id);
    refresh();
  }
  return (
    <div>
      <div className="topbar-row"><div className="welcome-title">Students</div></div>

      <div className="stu-stats">
        <div className="card stu-stat"><span className="stu-stat-ic"><Users size={18} /></span><strong>{stats.total}</strong><small>students in total</small></div>
        <div className="card stu-stat"><span className="stu-stat-ic new"><UserPlus size={18} /></span><strong>{stats.today}</strong><small>joined today</small></div>
        <div className="card stu-stat"><strong>{stats.week}</strong><small>joined in the last 7 days</small></div>
        <div className="card stu-stat"><strong>{stats.month}</strong><small>joined in the last 30 days</small></div>
        <div className="card stu-stat stu-chart" title="New students per week (last 8 weeks)">
          <div className="stu-bars">
            {stats.weeks.map((w, i) => (
              <span key={i} title={`${w.n} — ${w.label}`} style={{ height: `${Math.max(4, (w.n / stats.max) * 100)}%` }} className={i === stats.weeks.length - 1 ? 'now' : ''} />
            ))}
          </div>
          <small>new students per week</small>
        </div>
      </div>

      {newOnes.length > 0 && (
        <div className="card stu-new">
          <div className="stu-new-head"><Sparkles size={16} /> <strong>{newOnes.length} new student{newOnes.length > 1 ? 's' : ''}</strong> <span>joined since you last looked</span></div>
          <div className="stu-new-list">
            {newOnes.slice(0, 30).map(st => (
              <div key={st.id} className="stu-new-item">
                <span className="stu-avatar">{(st.name || '?').trim()[0]?.toUpperCase()}</span>
                <span className="stu-new-main"><b>{st.name}</b><small>{st.email || st.username}</small></span>
                <small className="stu-when">{ago(st.created_at)}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-2">
        <div className="card">
          <h3>Add a student</h3>
          {error && <div className="error-text">{error}</div>}
          <form onSubmit={createStudent}>
            <div className="field"><label>Full name</label>
              <input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></div>
            <div className="field"><label>Username</label>
              <input className="input" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} required /></div>
            <div className="field"><label>Password</label>
              <input className="input" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required /></div>
            <button className="btn">Create account</button>
          </form>
        </div>
        <div className="card">
          <div className="stu-list-head">
            <h3>All students ({students.length})</h3>
            <div className="seg-tabs sm">
              <button className={`seg-tab${sort === 'newest' ? ' active' : ''}`} onClick={() => setSort('newest')}>Newest</button>
              <button className={`seg-tab${sort === 'az' ? ' active' : ''}`} onClick={() => setSort('az')}>A–Z</button>
            </div>
          </div>
          {students.length > 6 && (
            <div className="stu-search"><Search size={14} /><input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, username or email" /></div>
          )}
          <table className="simple-table">
            <thead><tr><th>Name</th><th>Username</th><th>Joined</th><th></th></tr></thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.id} className={isNew(s) ? 'stu-row-new' : ''}>
                  <td style={{ fontWeight: 600 }}>{s.name}{isNew(s) && <span className="stu-pill">New</span>}</td>
                  <td>{s.username}</td>
                  <td className="stu-joined" title={new Date(s.created_at).toLocaleString()}>{ago(s.created_at)}</td>
                  <td><div className="row-actions">
                    <button className="btn secondary sm" onClick={() => resetPassword(s.id)}>Reset PW</button>
                    {isOwner && <button className="btn danger sm" onClick={() => remove(s.id)}>Delete</button>}
                  </div></td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={4} style={{ color: 'var(--text-muted)' }}>{students.length ? 'No student matches your search.' : 'No students yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {isOwner && (
        <div className="grid grid-2" style={{ marginTop: 18 }}>
          <div className="card">
            <h3>Add an assistant</h3>
            <p className="card-sub">
              Assistants log in at the same admin login and can use Students, Review Queue, Results, Result Sheets and Messages. They cannot add/remove tests, create mocks, edit lessons or delete students.
            </p>
            {aError && <div className="error-text">{aError}</div>}
            <form onSubmit={createAssistant}>
              <div className="field"><label>Full name</label>
                <input className="input" value={aForm.name} onChange={e => setAForm({ ...aForm, name: e.target.value })} required /></div>
              <div className="field"><label>Username</label>
                <input className="input" value={aForm.username} onChange={e => setAForm({ ...aForm, username: e.target.value })} required /></div>
              <div className="field"><label>Password (min 8 characters)</label>
                <input className="input" value={aForm.password} onChange={e => setAForm({ ...aForm, password: e.target.value })} minLength={8} required /></div>
              <button className="btn">Create assistant</button>
            </form>
          </div>
          <div className="card">
            <h3>Assistants ({assistants.length})</h3>
            <table className="simple-table">
              <thead><tr><th>Name</th><th>Username</th><th></th></tr></thead>
              <tbody>
                {assistants.map(a => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 600 }}>{a.name}</td><td>{a.username}</td>
                    <td><div className="row-actions">
                      <button className="btn secondary sm" onClick={() => resetAssistantPw(a.id)}>Reset PW</button>
                      <button className="btn danger sm" onClick={() => removeAssistant(a.id)}>Delete</button>
                    </div></td>
                  </tr>
                ))}
                {assistants.length === 0 && <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>No assistants yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
