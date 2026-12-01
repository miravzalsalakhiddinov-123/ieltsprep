import { useCallback, useEffect, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

// Desktop: the sidebar can be hidden to give the page the full width.
// The choice is remembered per browser; "[" toggles it (when not typing).
export function useSidebarHidden(key = 'sidebar-hidden') {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  const toggle = useCallback(() => setHidden(h => !h), []);
  useEffect(() => { try { localStorage.setItem(key, hidden ? '1' : '0'); } catch { /* ignore */ } }, [key, hidden]);
  useEffect(() => {
    const h = e => {
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      setHidden(x => !x);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return [hidden, toggle];
}

export function SidebarHideButton({ onClick }) {
  return (
    <button type="button" className="sb-hide-btn" onClick={onClick} title="Hide menu  [" aria-label="Hide menu">
      <PanelLeftClose size={17} strokeWidth={2} />
    </button>
  );
}

// Thin strip shown instead of the sidebar while it's hidden.
export function SidebarRail({ onShow, mark = 'I' }) {
  return (
    <div className="sb-rail">
      <span className="brand-mark">{mark}</span>
      <button type="button" className="sb-show-btn" onClick={onShow} title="Show menu  [" aria-label="Show menu">
        <PanelLeftOpen size={18} strokeWidth={2} />
      </button>
    </div>
  );
}
