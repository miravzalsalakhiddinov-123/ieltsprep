import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, Navigate } from 'react-router-dom';
import { Sun, Moon, LogOut, Menu, X, Timer, UserRound, Sparkles, LogIn, Search } from 'lucide-react';
import { GuestBanner } from '../context/TrialContext';
import { useStudyTimer, fmtClock, MODES } from '../context/StudyTimerContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSidebarHidden, SidebarHideButton, SidebarRail } from './SidebarToggle';
import { buildNav, useNavSettings } from './navConfig';
import ComingSoon from '../pages/ComingSoon';
import CommandPalette, { useCommandPalette } from './CommandPalette';

// Small "timer running" pill, shown while a study block is in progress.
function TimerPill({ mobile }) {
  const t = useStudyTimer();
  if (!t) return null;
  const inProgress = t.running || t.remainingMs < t.durationMs;
  if (!inProgress) return null;
  if (mobile) {
    return <NavLink to="/study" className="mobile-timer"><Timer size={13} strokeWidth={2.4} />{fmtClock(t.remainingMs)}</NavLink>;
  }
  return (
    <NavLink to="/study" className={`sidebar-timer${t.running ? ' running' : ''}`}>
      <span className="ap-live-dot" aria-hidden="true" />
      {t.running ? MODES[t.mode] : 'Paused'}
      <span className="sidebar-timer-time">{fmtClock(t.remainingMs)}</span>
    </NavLink>
  );
}

export default function StudentLayout() {
  const { logout, isGuest, user } = useAuth();
  const [cmdOpen, setCmdOpen] = useCommandPalette();
  const initials = (user?.name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const { dark, toggle } = useTheme();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sbHidden, toggleSb] = useSidebarHidden();
  const nav = buildNav(useNavSettings());
  // A section marked "Coming soon" shows the coming-soon page even if opened by its address.
  const soonItem = nav.flatMap(g => g.items).find(it => it.soon && !it.custom && (location.pathname === it.to || location.pathname.startsWith(it.to + '/')));

  // Close the mobile drawer whenever the route changes (e.g. after tapping a link).
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen]);

  return (
    <div className={`app-shell${sbHidden ? ' sb-hidden' : ''}`}>
      <header className="mobile-topbar">
        <div className="brand"><span className="brand-mark">I</span>IELTS Prep</div>
        <TimerPill mobile />
        <button className="mobile-menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
          <Menu size={22} strokeWidth={2.2} />
        </button>
      </header>

      {menuOpen && <div className="mobile-drawer-backdrop" onClick={() => setMenuOpen(false)} />}

      {sbHidden && <SidebarRail onShow={toggleSb} mark="I" />}
      <aside className={`sidebar${menuOpen ? ' open' : ''}`}>
        <div className="sidebar-top-row">
          <div className="brand"><span className="brand-mark">I</span>IELTS Prep</div>
          <SidebarHideButton onClick={toggleSb} />
          <button className="mobile-menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={20} strokeWidth={2.2} />
          </button>
        </div>
        <button className="sb-search" onClick={() => setCmdOpen(true)}>
          <Search size={15} /> <span>Search</span> <kbd>Ctrl K</kbd>
        </button>
        <nav className="sidebar-nav">
          {nav.map(group => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map(item => (
                <NavLink key={item.key} to={item.to} className={({ isActive }) => `${(isActive || item.alsoActive?.some(p => location.pathname.startsWith(p))) ? 'active' : ''}${item.soon ? ' is-soon' : ''}`}>
                  <item.icon size={18} strokeWidth={2} /><span className="nav-label">{item.label}</span>
                  {item.soon && <span className="nav-soon">Soon</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="bottom-actions">
          <TimerPill />
          <NavLink to={isGuest ? '/signup' : '/account'} className="sb-profile">
            <span className="sb-avatar">{isGuest ? <Sparkles size={15} /> : initials}</span>
            <span className="sb-profile-main">
              <b>{isGuest ? 'Guest' : user?.name}</b>
              <small>{isGuest ? 'Free trial' : 'Student'}</small>
            </span>
          </NavLink>
          {isGuest && <NavLink to="/signup" className="btn"><Sparkles size={15} strokeWidth={2} /> Create free account</NavLink>}
          <button className="btn secondary" onClick={toggle}>
            {dark ? <Sun size={15} strokeWidth={2} /> : <Moon size={15} strokeWidth={2} />} {dark ? 'Light mode' : 'Dark mode'}
          </button>
          {isGuest ? (
            <NavLink to="/login" className="btn secondary"><LogIn size={15} strokeWidth={2} /> Log in</NavLink>
          ) : (
            <button className="btn secondary" onClick={logout}>
              <LogOut size={15} strokeWidth={2} /> Log out
            </button>
          )}
        </div>
      </aside>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} nav={nav} />
      <main className="main-content">
        <GuestBanner />
        {isGuest && location.pathname === '/account' ? <Navigate to="/signup" replace /> : soonItem ? <ComingSoon item={soonItem} /> : <Suspense fallback={<div aria-busy="true" style={{ padding: 40, textAlign: 'center', color: 'var(--muted, #888)' }}>Loading…</div>}><Outlet /></Suspense>}
      </main>
    </div>
  );
}
