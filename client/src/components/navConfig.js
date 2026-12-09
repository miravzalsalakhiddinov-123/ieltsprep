import {
  LayoutDashboard, BarChart3, Headphones, FileCheck2, BookMarked, Info, MessagesSquare, Timer, Library,
  Sparkles, BookOpen, Mic, PenLine, Trophy, Users, CalendarDays, Video, MessageCircle, Target, Layers, ListChecks, SpellCheck2
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/client';

// The student sidebar. `key` is what the admin's "Coming soon" settings refer to.
export const NAV_GROUPS = [
  {
    key: 'main', label: 'Main',
    items: [
      { key: 'dashboard', to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { key: 'practice', to: '/practice', label: 'Listening & Reading', icon: Headphones },
      { key: 'speaking-writing', to: '/speaking-writing', label: 'Speaking & Writing', icon: MessagesSquare },
      { key: 'mock', to: '/mock', label: 'Full Mock', icon: FileCheck2 },
      { key: 'study', to: '/study', label: 'Study Timer', icon: Timer },
      { key: 'planner', to: '/planner', label: 'Planner', icon: ListChecks }
    ]
  },
  {
    key: 'learning', label: 'Learning',
    items: [
      { key: 'trainer', to: '/trainer', label: 'Listening & Reading Trainer', icon: Target },
      { key: 'courses', to: '/courses', label: 'Courses', icon: Library },
      { key: 'vocabulary', to: '/vocabulary', label: 'Vocabulary', icon: BookMarked },
      { key: 'grammar', to: '/grammar', label: 'Grammar', icon: SpellCheck2 },
      { key: 'analytics', to: '/analytics', label: 'Analytics', icon: BarChart3 }
    ]
  },
  {
    key: 'more', label: 'More',
    items: [
      { key: 'about', to: '/about', label: 'About', icon: Info }
    ]
  }
];

export const CUSTOM_ICONS = {
  sparkles: Sparkles, book: BookOpen, mic: Mic, pen: PenLine, headphones: Headphones, trophy: Trophy,
  users: Users, calendar: CalendarDays, video: Video, message: MessageCircle, target: Target, layers: Layers
};

const DEFAULT = { soon: ['vocabulary'], custom: [] };
let cache = null;
const listeners = new Set();

export function setNavSettings(v) { cache = v; listeners.forEach(f => f(v)); }

// Admin "coming soon" settings for the sidebar, fetched once and shared.
export function useNavSettings() {
  const [v, setV] = useState(cache || DEFAULT);
  useEffect(() => {
    listeners.add(setV);
    if (!cache) api.navSettings().then(setNavSettings).catch(() => {});
    return () => listeners.delete(setV);
  }, []);
  return v;
}

// Groups with the admin's settings applied: soon flags + extra items.
export function buildNav(settings) {
  const soon = new Set(settings?.soon || []);
  return NAV_GROUPS.map(g => ({
    ...g,
    items: [
      ...g.items.map(it => ({ ...it, soon: soon.has(it.key) })),
      ...(settings?.custom || []).filter(c => c.group === g.key).map(c => ({
        key: `c-${c.id}`, to: `/soon/c-${c.id}`, label: c.label, icon: CUSTOM_ICONS[c.icon] || Sparkles, soon: true, custom: true, note: c.note
      }))
    ]
  }));
}
