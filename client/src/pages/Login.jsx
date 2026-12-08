import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import GoogleIcon from '../components/GoogleIcon';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';

const MODE = import.meta.env.VITE_APP_MODE || 'full';
// The brand line above the heading already says "IELTS Prep", so the heading
// itself doesn't repeat it.
const HEADING = MODE === 'admin' ? 'Admin Panel' : MODE === 'student' ? 'Student Portal' : 'Welcome back';
const SUBTEXT = MODE === 'admin'
  ? 'Log in with your admin username and password.'
  : 'Log in with your username and password.';
const SHOW_SIGNUP_LINK = MODE !== 'admin';
// Google sign-in is for students only — the admin portal stays
// password-only since it's not something you'd want students' Google
// accounts anywhere near.
const SHOW_GOOGLE_BUTTON = MODE !== 'admin';

const GOOGLE_ERROR_MESSAGES = {
  google_access_denied: 'Google sign-in was cancelled.',
  google_no_code: 'Google sign-in didn\u2019t complete. Please try again.',
  google_token_exchange: 'Could not complete Google sign-in. Please try again.',
  google_profile: 'Could not read your Google profile. Please try again.',
  google_incomplete_profile: 'Your Google account is missing an email address, so we can\u2019t sign you in that way.'
};

export default function Login() {
  const { login, logout, startGuest, user } = useAuth();
  const [trying, setTrying] = useState(false);
  async function tryFree() {
    setTrying(true); setError('');
    try { if (user?.role !== 'guest') await startGuest(); navigate('/dashboard'); }
    catch (err) { setError(err.message || 'Free trial is not available right now.'); }
    finally { setTrying(false); }
  }
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const googleErrorParam = searchParams.get('error');
  const [error, setError] = useState(
    googleErrorParam ? (GOOGLE_ERROR_MESSAGES[googleErrorParam] || 'Google sign-in failed. Please try again.') : ''
  );
  const [busy, setBusy] = useState(false);
  const [unverified, setUnverified] = useState(false);
  const [resendDone, setResendDone] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setUnverified(false);
    setResendDone(false);
    setBusy(true);
    try {
      const user = await login(username, password);
      if (MODE === 'admin' && user.role !== 'admin' && user.role !== 'assistant') {
        await logout();
        setError('This is the admin portal. Please use the student site to log in.');
        return;
      }
      if (MODE === 'student' && user.role !== 'student') {
        await logout();
        setError('This is the student portal. Please use the admin site to log in.');
        return;
      }
      navigate(user.role === 'admin' || user.role === 'assistant' ? '/admin/students' : '/dashboard');
    } catch (err) {
      setError(err.message || 'Login failed');
      if ((err.message || '').toLowerCase().includes('verify your email')) setUnverified(true);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    try {
      await api.resendVerification(username);
      setResendDone(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="auth-brand"><span className="brand-mark">{MODE === 'admin' ? 'A' : 'I'}</span>IELTS Prep</div>
        <h1>{HEADING}</h1>
        <p>{SUBTEXT}</p>
        {error && <div className="error-text">{error}</div>}
        {unverified && !resendDone && (
          <p style={{ marginTop: -6 }}>
            <button type="button" className="btn secondary sm" onClick={handleResend} disabled={busy}>
              Resend verification email
            </button>
          </p>
        )}
        {resendDone && <div className="auth-success">Verification email sent — check your inbox.</div>}
        <div className="field">
          <label>Username</label>
          <input className="input" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoFocus />
        </div>
        <div className="field">
          <label>Password</label>
          <div className="password-field">
            <input
              className="input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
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
        <button className="btn block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        {SHOW_GOOGLE_BUTTON && (
          <>
            <div className="auth-divider">or</div>
            <a
              href="/api/auth/google"
              className="btn secondary block"
              style={{ gap: 8, padding: '10px 16px' }}
            >
              <GoogleIcon />
              Sign in with Google
            </a>
          </>
        )}
        {SHOW_SIGNUP_LINK && (
          <button type="button" className="btn block trial-try" onClick={tryFree} disabled={trying}>
            <Sparkles size={16} /> {user?.role === 'guest' ? 'Back to exploring free' : trying ? 'Opening…' : 'Try it free — no sign-up needed'}
          </button>
        )}
        {SHOW_SIGNUP_LINK && (
          <p className="auth-foot">
            Don't have an account? <Link to="/signup">Sign up</Link>
          </p>
        )}
      </form>
    </div>
  );
}
