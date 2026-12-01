import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Loader2, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';
import { api } from '../api/client';

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [status, setStatus] = useState('checking'); // checking | ok | error

  useEffect(() => {
    if (!token) { setStatus('error'); return; }
    api.verifyEmail(token).then(() => setStatus('ok')).catch(() => setStatus('error'));
  }, [token]);

  return (
    <div className="login-wrap">
      <div className="login-card" style={{ textAlign: 'center' }}>
        {status === 'checking' && (
          <>
            <div className="auth-icon"><Loader2 size={26} strokeWidth={2} className="spin" /></div>
            <h1>Verifying…</h1>
            <p>Hang on a moment.</p>
          </>
        )}
        {status === 'ok' && (
          <>
            <div className="auth-icon ok"><CheckCircle2 size={26} strokeWidth={2} /></div>
            <h1>Email verified!</h1>
            <p>Your account is active. You can log in now.</p>
            <Link className="btn block" to="/login">Continue to log in <ArrowRight size={15} strokeWidth={2.2} /></Link>
          </>
        )}
        {status === 'error' && (
          <>
            <div className="auth-icon bad"><AlertTriangle size={26} strokeWidth={2} /></div>
            <h1>Link invalid or expired</h1>
            <p>This verification link no longer works. Try logging in — you'll get an option to resend it.</p>
            <Link className="btn secondary block" to="/login">Back to log in</Link>
          </>
        )}
      </div>
    </div>
  );
}
