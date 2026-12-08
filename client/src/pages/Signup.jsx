import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff, MailCheck, ArrowRight, Gift, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import GoogleIcon from '../components/GoogleIcon';
import { api } from '../api/client';

export default function Signup() {
  const navigate = useNavigate();
  const { user, clearUser } = useAuth();
  const wasGuest = user?.role === 'guest';
  const [kept, setKept] = useState(false); // the guest's trial progress moved into the new account
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false); // true once the account has actually been created

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (!name.trim() || !username.trim() || !email.trim() || !password) {
      setError('Please fill in every field.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.register(name.trim(), username.trim(), password, email.trim());
      if (res?.converted || wasGuest) { setKept(true); clearUser(); }
      // Deliberately not logging the user in here — they see the
      // confirmation below, then go to the login page and sign in with the
      // credentials they just chose.
      setDone(true);
    } catch (err) {
      setError(err.message || 'Could not create account');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="login-wrap">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div className="auth-icon"><MailCheck size={26} strokeWidth={2} /></div>
          <h1>Check your email</h1>
          <p>We've sent a verification link to <b>{email.trim()}</b>. Click it to activate your account, then log in with the username and password you just chose.</p>
          {kept && <div className="auth-success" style={{ textAlign: 'left' }}><Gift size={15} style={{ verticalAlign: -3 }} /> Everything you tried as a guest — scores, answers and lessons — is saved in your new account.</div>}
          <button className="btn block" onClick={() => navigate('/login')}>
            Continue to log in <ArrowRight size={15} strokeWidth={2.2} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="auth-brand"><span className="brand-mark">I</span>IELTS Prep</div>
        <h1>{wasGuest ? 'Save your progress — it’s free' : 'Create your account'}</h1>
        {wasGuest ? (
          <div className="signup-perks">
            <span><Check size={14} /> Every Reading & Listening test, full mocks and the Trainer</span>
            <span><Check size={14} /> Writing & Speaking checked by your teacher</span>
            <span><Check size={14} /> The whole vocabulary book, courses and progress analytics</span>
            <span><Check size={14} /> What you’ve already done as a guest is kept</span>
          </div>
        ) : (
          <p>Sign up to start studying — you'll log in separately once your account is created.</p>
        )}
        <a
          href="/api/auth/google"
          className="btn secondary block"
          style={{ gap: 8, padding: '10px 16px' }}
        >
          <GoogleIcon />
          Sign up with Google
        </a>
        <div className="auth-divider">or use a username and password</div>
        {error && <div className="error-text">{error}</div>}
        <div className="field">
          <label>Full name</label>
          <input className="input" value={name} onChange={e => setName(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label>Username</label>
          <input className="input" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" />
        </div>
        <div className="field">
          <label>Email</label>
          <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <div className="field">
          <label>Password</label>
          <div className="password-field">
            <input
              className="input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="new-password"
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword(s => !s)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff size={17} strokeWidth={2} /> : <Eye size={17} strokeWidth={2} />}
            </button>
          </div>
        </div>
        <div className="field">
          <label>Confirm password</label>
          <input
            className="input"
            type={showPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        <button className="btn block" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="auth-foot">
          Already have an account? <Link to="/login">Log in</Link>
          {wasGuest && <><br /><Link to="/dashboard">← Keep exploring for free</Link></>}
        </p>
      </form>
    </div>
  );
}
