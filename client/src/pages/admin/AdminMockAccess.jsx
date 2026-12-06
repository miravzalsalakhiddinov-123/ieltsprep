import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Check, X, Clock, Undo2, FileCheck2, Plus } from 'lucide-react';
import { api } from '../../api/client';

const when = d => d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

// Students ask for a mock test to be opened; owner and assistants decide.
export default function AdminMockAccess() {
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [replies, setReplies] = useState({});
  const [busy, setBusy] = useState(null);
  const [mocks, setMocks] = useState([]);
  const [students, setStudents] = useState([]);
  const [grant, setGrant] = useState({ mock: '', student: '' });
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    setRows(null);
    api.mockAccessRequests(tab).then(setRows).catch(e => setError(e.message));
  }, [tab]);
  useEffect(load, [load]);
  useEffect(() => {
    api.listMocks().then(setMocks).catch(() => {});
    api.listStudents().then(setStudents).catch(() => {});
  }, []);

  const key = r => `${r.mock_id}-${r.user_id}`;
  async function act(r, kind) {
    setBusy(key(r)); setError('');
    try {
      if (kind === 'approve') await api.approveMockAccess(r.mock_id, r.user_id, replies[key(r)] || '');
      else if (kind === 'deny') await api.denyMockAccess(r.mock_id, r.user_id, replies[key(r)] || '');
      else if (kind === 'revoke') {
        if (!window.confirm(`Close “${r.mock_title}” for ${r.student_name}? Sections already submitted stay.`)) { setBusy(null); return; }
        await api.revokeMockAccess(r.mock_id, r.user_id);
      }
      setRows(rs => rs.filter(x => key(x) !== key(r)));
      window.dispatchEvent(new Event('mock-access-changed'));
    } catch (e) { setError(e.message); }
    setBusy(null);
  }
  async function giveAccess(e) {
    e.preventDefault();
    if (!grant.mock || !grant.student) return;
    setError(''); setMsg('');
    try {
      await api.approveMockAccess(grant.mock, grant.student, '');
      const s = students.find(x => String(x.id) === String(grant.student));
      const m = mocks.find(x => String(x.id) === String(grant.mock));
      setMsg(`Opened “${m?.title}” for ${s?.name}.`);
      setGrant({ mock: '', student: '' });
      window.dispatchEvent(new Event('mock-access-changed'));
      if (tab !== 'pending') load(); else load();
    } catch (err) { setError(err.message); }
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Mock Access</div>
          <div className="section-head-sub">Students can only start a mock test after you open it for them. Approve or decline their requests here — they get a message either way.</div>
        </div>
      </div>

      <form className="card compact mac-grant" onSubmit={giveAccess}>
        <strong className="icon-text"><Plus size={15} /> Open a mock for a student</strong>
        <select className="input" value={grant.mock} onChange={e => setGrant(g => ({ ...g, mock: e.target.value }))}>
          <option value="">Mock test…</option>
          {mocks.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select>
        <select className="input" value={grant.student} onChange={e => setGrant(g => ({ ...g, student: e.target.value }))}>
          <option value="">Student…</option>
          {students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button className="btn" disabled={!grant.mock || !grant.student}>Open</button>
        {msg && <span className="atr-saved">{msg}</span>}
      </form>

      <div className="seg-tabs mac-tabs">
        {[['pending', 'Requests'], ['approved', 'Open'], ['denied', 'Declined']].map(([k, l]) => (
          <button key={k} className={`seg-tab${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {error && <div className="error-text">{error}</div>}
      {!rows ? <div className="test-item-skeleton" style={{ height: 160 }} /> : rows.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-icon">{tab === 'pending' ? <KeyRound size={22} /> : <FileCheck2 size={22} />}</div>
          <div className="empty-state-title">{tab === 'pending' ? 'No requests waiting' : tab === 'approved' ? 'No mocks open yet' : 'Nothing declined'}</div>
          <div className="empty-state-sub">{tab === 'pending' ? 'When a student asks to take a mock test, it appears here.' : ''}</div>
        </div>
      ) : (
        <div className="sp-admin-list">
          {rows.map(r => (
            <div key={key(r)} className="card compact mac-row">
              <div className="mac-main">
                <div className="mac-title"><strong>{r.student_name}</strong> <span>→ {r.mock_title}</span></div>
                <div className="mac-meta">
                  {tab === 'pending'
                    ? <span className="icon-text"><Clock size={12} /> Requested {when(r.requested_at)}</span>
                    : <span>{tab === 'approved' ? 'Opened' : 'Declined'} {when(r.decided_at)}{r.decided_by_name ? ` by ${r.decided_by_name}` : ''}</span>}
                  {r.sections_total > 0 && <span>{r.sections_done}/{r.sections_total} sections submitted</span>}
                </div>
                {r.note && <div className="mac-note">“{r.note}”</div>}
                {tab !== 'pending' && r.reply && <div className="mac-note reply">Your reply: “{r.reply}”</div>}
                {tab === 'pending' && (
                  <input className="input mac-reply" maxLength={500} value={replies[key(r)] || ''} placeholder="Optional reply to the student"
                    onChange={e => setReplies(x => ({ ...x, [key(r)]: e.target.value }))} />
                )}
              </div>
              <div className="row-actions mac-actions">
                {tab === 'pending' && <>
                  <button className="btn sm" disabled={busy === key(r)} onClick={() => act(r, 'approve')}><Check size={14} /> Approve</button>
                  <button className="btn secondary sm" disabled={busy === key(r)} onClick={() => act(r, 'deny')}><X size={14} /> Decline</button>
                </>}
                {tab === 'approved' && <button className="btn secondary sm" disabled={busy === key(r)} onClick={() => act(r, 'revoke')}><Undo2 size={14} /> Close access</button>}
                {tab === 'denied' && <button className="btn sm" disabled={busy === key(r)} onClick={() => act(r, 'approve')}><Check size={14} /> Approve now</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
