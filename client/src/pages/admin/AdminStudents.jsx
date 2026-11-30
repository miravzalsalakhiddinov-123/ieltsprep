import { useEffect, useState } from 'react';
import { api } from '../../api/client';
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
  function refresh() { api.listStudents().then(setStudents); }
  useEffect(refresh, []);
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
          <h3>All students ({students.length})</h3>
          <table className="simple-table">
            <thead><tr><th>Name</th><th>Username</th><th></th></tr></thead>
            <tbody>
              {students.map(s => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 600 }}>{s.name}</td>
                  <td>{s.username}</td>
                  <td><div className="row-actions">
                    <button className="btn secondary sm" onClick={() => resetPassword(s.id)}>Reset PW</button>
                    {isOwner && <button className="btn danger sm" onClick={() => remove(s.id)}>Delete</button>}
                  </div></td>
                </tr>
              ))}
              {students.length === 0 && <tr><td colSpan={3} style={{ color: 'var(--text-muted)' }}>No students yet.</td></tr>}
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
