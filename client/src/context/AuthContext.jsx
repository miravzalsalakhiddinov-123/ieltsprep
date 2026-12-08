import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.me().then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  async function login(username, password) {
    const u = await api.login(username, password);
    setUser(u);
    return u;
  }

  async function logout() {
    // a deliberate log-out shouldn't drop them straight back in as a trial guest
    try { sessionStorage.setItem('ielts_no_guest', '1'); } catch { /* ignore */ }
    await api.logout();
    setUser(null);
  }

  // Free trial: a first-time visitor explores as a guest (no sign-up).
  async function startGuest() {
    try { sessionStorage.removeItem('ielts_no_guest'); } catch { /* ignore */ }
    const u = await api.startGuest();
    setUser(u);
    return u;
  }

  // After a guest signs up the server signs them out (they verify their email,
  // then log in) — drop the guest locally without starting a new trial.
  function clearUser() {
    try { sessionStorage.setItem('ielts_no_guest', '1'); } catch { /* ignore */ }
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, startGuest, clearUser, isGuest: user?.role === 'guest', updateUser: u => setUser(prev => ({ ...prev, ...u })) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
