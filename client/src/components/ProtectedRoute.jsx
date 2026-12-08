import { Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// 'full' (default, single combined deploy) | 'admin' | 'student' — set via the
// VITE_APP_MODE build-time env var when deploying admin and student panels as
// two separate Vercel projects/links. See DEPLOY.md.
const MODE = import.meta.env.VITE_APP_MODE || 'full';

// role: a single role, or roles: an array of allowed roles.
// Student pages are also open to free-trial guests: a first-time visitor who
// isn't signed in is let in as a guest automatically (no sign-up wall), so a
// shared link or the home page shows the real site straight away.
export default function ProtectedRoute({ role, roles, children }) {
  const base = roles || (role ? [role] : null);
  const allowed = base && base.includes('student') ? [...base, 'guest'] : base;
  const { user, loading, logout, startGuest } = useAuth();
  const location = useLocation();
  const [guestFailed, setGuestFailed] = useState(false);
  const wrongPortal = !loading && !!user && !!allowed && !allowed.includes(user.role);
  const canTry = !!allowed && allowed.includes('guest') && MODE !== 'admin';

  // On a restricted (admin-only or student-only) deployment, an account of
  // the wrong role has nowhere to land — the other portal's routes aren't
  // even mounted. Rather than risk a redirect loop, sign them out cleanly
  // and drop them back on that deployment's own login screen.
  useEffect(() => {
    if (wrongPortal && MODE !== 'full') logout();
  }, [wrongPortal]);

  useEffect(() => {
    if (loading || user || !canTry || guestFailed) return;
    let skip = false;
    try { skip = sessionStorage.getItem('ielts_no_guest') === '1'; } catch { /* ignore */ }
    if (skip) { setGuestFailed(true); return; }
    startGuest().catch(() => setGuestFailed(true));
  }, [loading, user, canTry, guestFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return null;
  if (!user) {
    if (canTry && !guestFailed) return null;   // starting the free trial…
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (wrongPortal) {
    if (MODE !== 'full') return null; // signing out via the effect above
    return <Navigate to={user.role === 'admin' || user.role === 'assistant' ? '/admin' : '/dashboard'} replace />;
  }
  return children;
}
