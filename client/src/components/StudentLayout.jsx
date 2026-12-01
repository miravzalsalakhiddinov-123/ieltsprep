import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Sun, Moon, LogOut, LayoutDashboard, BarChart3, Headphones, FileCheck2, BookMarked, Info, Menu, X, MessagesSquare, Timer, UserRound, Library } from 'lucide-react';
import { useStudyTimer, fmtClock, MODES } from '../context/StudyTimerContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSidebarHidden, SidebarHideButton, SidebarRail } from './SidebarToggle';

const NAV_GROUPS = [
  {
    label: 'Main',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/practice', label: 'Listening & Reading', icon: Headphones },
      { to: '/mock', label: 'Full Mock', icon: FileCheck2 },
      { to: '/speaking-writing', label: 'Speaking & Writing', icon: MessagesSquare },
      { to: '/study', label: 'Study Timer', icon: Timer }
    ]
  },
  {
    label: 'Learning',
    items: [
      { to: '/courses', label: 'Courses', icon: Library },
      { to: '/vocabulary', label: 'Vocabulary', icon: BookMarked },
      { to: '/analytics', label: 'Analytics', icon: BarChart3 }
    ]
  },
  {
    label: 'More',
    items: [
      { to: '/about', label: 'About', icon: Info }
    ]
  }
];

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
  const { logout } = useAuth();
  const { dark, toggle } = useTheme();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sbHidden, toggleSb] = useSidebarHidden();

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
        <nav className="sidebar-nav">
          {NAV_GROUPS.map(group => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map(item => (
                <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive || item.alsoActive?.some(p => location.pathname.startsWith(p))) ? 'active' : ''}>
                  <item.icon size={18} strokeWidth={2} />{item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="bottom-actions">
          <TimerPill />
          <NavLink to="/account" className="btn secondary"><UserRound size={15} strokeWidth={2} /> Account</NavLink>
          <button className="btn secondary" onClick={toggle}>
            {dark ? <Sun size={15} strokeWidth={2} /> : <Moon size={15} strokeWidth={2} />} {dark ? 'Light mode' : 'Dark mode'}
          </button>
          <button className="btn secondary" onClick={logout}>
            <LogOut size={15} strokeWidth={2} /> Log out
          </button>
        </div>
      </aside>
      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}
