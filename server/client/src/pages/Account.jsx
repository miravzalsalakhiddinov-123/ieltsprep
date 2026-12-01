import { useEffect, useState } from 'react';
import { UserRound, KeyRound, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';

function PasswordInput({ value, onChange, show, autoComplete, placeholder }) {
  return (
    <input className="input" type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)}
      autoComplete={autoComplete} placeholder={placeholder} />
  );
}

// Profile details + change password. Used by students and staff.
export default function Account() {
  const [me, setMe] = useState(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.myAccount().then(setMe).catch(() => {}); }, []);

  async function submit(e) {
    e.preventDefault();
    setError(''); setDone(false);
    if (next.length < 6) { setError('The new password must be at least 6 characters.'); return; }
    if (next !== confirm) { setError('The two new passwords don’t match.'); return; }
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setDone(true); setCurrent(''); setNext(''); setConfirm('');
      setMe(m => (m ? { ...m, has_password: true } : m));
    } catch (err) {
      setError(err.message || 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  }

  const needsCurrent = me ? me.has_password : true;

  return (
    <div style={{ maxWidth: 760 }}>
      <div className="section-head">
        <div>
          <div className="section-head-title">Account</div>
          <div className="section-head-sub">Your login details.</div>
        </div>
      </div>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 className="icon-text" style={{ gap: 8 }}><UserRound size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> Profile</h3>
          {!me ? <div className="test-item-skeleton" style={{ height: 90 }} /> : (
            <dl className="account-dl">
              <dt>Name</dt><dd>{me.name}</dd>
              <dt>Username</dt><dd>{me.username}</dd>
              {me.email && <><dt>Email</dt><dd>{me.email}</dd></>}
              <dt>Member since</dt><dd>{new Date(me.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
            </dl>
          )}
        </div>

        <form className="card" onSubmit={submit} noValidate>
          <h3 className="icon-text" style={{ gap: 8 }}><KeyRound size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> {needsCurrent ? 'Change password' : 'Set a password'}</h3>
          {!needsCurrent && <p className="card-sub">You sign in with Google. Set a password to also log in with your username.</p>}
          {error && <div className="error-text">{error}</div>}
          {done && <div className="auth-success icon-text"><CheckCircle2 size={15} strokeWidth={2.2} /> Password updated.</div>}
          {needsCurrent && (
            <div className="field"><label>Current password</label>
              <PasswordInput value={current} onChange={setCurrent} show={show} autoComplete="current-password" /></div>
          )}
          <div className="field"><label>New password</label>
            <PasswordInput value={next} onChange={setNext} show={show} autoComplete="new-password" placeholder="At least 6 characters" /></div>
          <div className="field"><label>Repeat new password</label>
            <PasswordInput value={confirm} onChange={setConfirm} show={show} autoComplete="new-password" /></div>
          <div className="account-actions">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : needsCurrent ? 'Change password' : 'Set password'}</button>
            <button type="button" className="btn secondary sm" onClick={() => setShow(s => !s)}>
              {show ? <><EyeOff size={13} strokeWidth={2.2} /> Hide</> : <><Eye size={13} strokeWidth={2.2} /> Show</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
