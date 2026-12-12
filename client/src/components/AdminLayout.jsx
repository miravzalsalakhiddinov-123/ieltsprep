import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Users, ClipboardList, GraduationCap, BookMarked, FileCheck2,
  BarChart3, PenSquare, MessageSquare, Zap, Sun, Moon, LogOut, Share2, Menu, X, ClipboardCheck, Mic, Timer, UserRound, Library, MessageCircle, Brain, PanelLeft, Trophy, Target, AudioLines, KeyRound, Gift
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSidebarHidden, SidebarHideButton, SidebarRail } from './SidebarToggle';

const NAV_GROUPS = [
  {
    label: 'Content',
    items: [
      { to: '/admin/courses', label: 'Courses', icon: Library },
      { ownerOnly: true, to: '/admin/tests', label: 'Tests', icon: ClipboardList },
      { ownerOnly: true, to: '/admin/lessons', label: 'Samples', icon: GraduationCap },
      { ownerOnly: true, to: '/admin/speaking-topics', label: 'Speaking Topics', icon: MessageCircle },
      { ownerOnly: true, to: '/admin/speaking-sim', label: 'Speaking Simulation', icon: AudioLines },
      { ownerOnly: true, to: '/admin/memory-reading', label: 'Memory Reading', icon: Brain },
      { ownerOnly: true, to: '/admin/trainer', label: 'L&R Trainer', icon: Target },
      { ownerOnly: true, to: '/admin/challenges', label: 'Challenges', icon: Trophy },
      { ownerOnly: true, to: '/admin/vocabulary', label: 'Vocabulary', icon: BookMarked },
      { ownerOnly: true, to: '/admin/mocks', label: 'Mock Bundles', icon: FileCheck2 }
    ]
  },
  {
    label: 'Operations',
    items: [
      { to: '/admin/students', label: 'Students', icon: Users, badge: 'students' },
      { to: '/admin/mock-access', label: 'Mock Access', icon: KeyRound, badge: 'mockAccess' },
      { to: '/admin/vocab-book', label: 'Vocabulary Book', icon: BookMarked },
      { to: '/admin/results', label: 'Results', icon: BarChart3 },
      { to: '/admin/sheets', label: 'Result Sheets', icon: Share2 },
      { to: '/admin/grading', label: 'Review Queue', icon: ClipboardCheck },
      { to: '/admin/studio', label: 'Correction Studio', icon: PenSquare },
      { to: '/admin/speaking', label: 'Speaking', icon: Mic },
      { to: '/admin/study', label: 'Study Time', icon: Timer },
      { to: '/admin/messages', label: 'Messages', icon: MessageSquare },
      { ownerOnly: true, to: '/admin/trial', label: 'Free Trial', icon: Gift },
      { ownerOnly: true, to: '/admin/motivation', label: 'Daily Boost', icon: Zap },
      { ownerOnly: true, to: '/admin/sidebar', label: 'Student Sidebar', icon: PanelLeft }
    ]
  }
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const isOwner = user?.role === 'admin';
  const { dark, toggle } = useTheme();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sbHidden, toggleSb] = useSidebarHidden();
  const title = isOwner ? 'Admin Panel' : 'Assistant Panel';
  // pending mock-access requests → badge in the sidebar
  const [badges, setBadges] = useState({});
  useEffect(() => {
    let alive = true;
    const load = () => {
      api.mockAccessCount().then(r => { if (alive) setBadges(b => ({ ...b, mockAccess: r.pending })); }).catch(() => {});
      api.newStudentsCount().then(r => { if (alive) setBadges(b => ({ ...b, students: r.count })); }).catch(() => {});
    };
    load();
    const iv = setInterval(load, 60000);
    window.addEventListener('mock-access-changed', load);
    window.addEventListener('students-seen', load);
    return () => { alive = false; clearInterval(iv); window.removeEventListener('mock-access-changed', load); window.removeEventListener('students-seen', load); };
  }, [location.pathname]);

  // Same mobile drawer behaviour as the student side: close on navigation,
  // lock page scroll while open.
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen]);

  return (
    <div className={`app-shell${sbHidden ? ' sb-hidden' : ''}`}>
      <header className="mobile-topbar">
        <div className="brand"><span className="brand-mark">A</span>{title}</div>
        <button className="mobile-menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
          <Menu size={22} strokeWidth={2.2} />
        </button>
      </header>

      {menuOpen && <div className="mobile-drawer-backdrop" onClick={() => setMenuOpen(false)} />}

      {sbHidden && <SidebarRail onShow={toggleSb} mark="A" />}
      <aside className={`sidebar${menuOpen ? ' open' : ''}`}>
        <div className="sidebar-top-row">
          <div className="brand"><span className="brand-mark">A</span>{title}</div>
          <SidebarHideButton onClick={toggleSb} />
          <button className="mobile-menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={20} strokeWidth={2.2} />
          </button>
        </div>
        <nav>
          {NAV_GROUPS.map(g => ({ ...g, items: g.items.filter(i => isOwner || !i.ownerOnly) })).filter(g => g.items.length).map(group => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map(item => (
                <NavLink key={item.to} to={item.to} className={({ isActive }) => isActive ? 'active' : ''}>
                  <item.icon size={18} strokeWidth={2} />{item.label}
                  {item.badge && badges[item.badge] > 0 && <span className={`nav-badge${item.badge === 'students' ? ' new' : ''}`} title={item.badge === 'students' ? 'New students since you last looked' : undefined}>{item.badge === 'students' ? `+${badges[item.badge]}` : badges[item.badge]}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="bottom-actions">
          <NavLink to="/admin/account" className="btn secondary"><UserRound size={15} strokeWidth={2} /> Account</NavLink>
          <button className="btn secondary" onClick={toggle}>
            {dark ? <Sun size={15} strokeWidth={2} /> : <Moon size={15} strokeWidth={2} />} {dark ? 'Light mode' : 'Dark mode'}
          </button>
          <button className="btn secondary" onClick={logout}>
            <LogOut size={15} strokeWidth={2} /> Log out
          </button>
        </div>
      </aside>
      <main className="main-content">
        <Suspense fallback={<div aria-busy="true" style={{ padding: 40, textAlign: 'center', color: 'var(--muted, #888)' }}>Loading…</div>}><Outlet /></Suspense>
      </main>
    </div>
  );
}
