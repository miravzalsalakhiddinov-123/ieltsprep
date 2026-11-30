import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  // Remember the student's own choice; fall back to the system setting.
  const [dark, setDark] = useState(() => {
    try {
      const saved = localStorage.getItem('ielts-theme');
      if (saved === 'dark' || saved === 'light') return saved === 'dark';
    } catch (_) { /* storage unavailable */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('ielts-theme', dark ? 'dark' : 'light'); } catch (_) { /* ignore */ }
  }, [dark]);

  return (
    <ThemeContext.Provider value={{ dark, toggle: () => setDark(d => !d) }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
