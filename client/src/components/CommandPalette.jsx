import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, CornerDownLeft, Layers, BarChart3, Sparkles, Timer, PenLine, Mic, BookOpen, Languages } from 'lucide-react';
import { api } from '../api/client';

// Quick jump (Ctrl/⌘ + K): type a few letters to open any page, a deck or a quick action.
export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return [open, setOpen];
}

const ACTIONS = [
  { label: 'Take a Reading test', to: '/practice?skill=reading', icon: BookOpen, group: 'Actions' },
  { label: 'Take a Listening test', to: '/practice?skill=listening', icon: Languages, group: 'Actions' },
  { label: 'Write an essay', to: '/speaking-writing?tab=writing', icon: PenLine, group: 'Actions' },
  { label: 'Practise speaking', to: '/speaking-writing?tab=speaking', icon: Mic, group: 'Actions' },
  { label: 'Task 1 model reports', to: '/speaking-writing?tab=writing&view=models', icon: BarChart3, group: 'Actions' },
  { label: 'Start the study timer', to: '/study', icon: Timer, group: 'Actions' },
  { label: 'Grammar diagnostic test', to: '/grammar/diagnostic', icon: Sparkles, group: 'Actions' }
];

export default function CommandPalette({ open, onClose, nav }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const [decks, setDecks] = useState([]);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQ(''); setI(0);
    setTimeout(() => inputRef.current?.focus(), 20);
    api.myDecks().then(d => setDecks(d || [])).catch(() => {});
  }, [open]);

  const items = useMemo(() => {
    const pages = nav.flatMap(g => g.items.filter(it => !it.soon).map(it => ({ label: it.label, to: it.to, icon: it.icon, group: 'Pages' })));
    const deckItems = decks.map(d => ({ label: d.title, hint: `${d.cards} cards`, to: `/vocabulary/my/${d.id}`, icon: Layers, group: 'My flashcards' }));
    const all = [...pages, ...ACTIONS, ...deckItems];
    const s = q.trim().toLowerCase();
    if (!s) return all.slice(0, 14);
    return all
      .map(x => ({ x, at: x.label.toLowerCase().indexOf(s) }))
      .filter(r => r.at >= 0 || r.x.label.toLowerCase().split(/\s+/).some(w => w.startsWith(s)))
      .sort((a, b) => (a.at < 0 ? 99 : a.at) - (b.at < 0 ? 99 : b.at))
      .map(r => r.x).slice(0, 14);
  }, [q, nav, decks]);

  useEffect(() => { setI(0); }, [q]);
  if (!open) return null;

  const go = it => { onClose(); navigate(it.to); };
  function onKey(e) {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setI(x => Math.min(items.length - 1, x + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setI(x => Math.max(0, x - 1)); }
    else if (e.key === 'Enter' && items[i]) go(items[i]);
  }
  let lastGroup = null;
  return (
    <div className="cmdk-backdrop" onMouseDown={onClose}>
      <div className="cmdk" onMouseDown={e => e.stopPropagation()} role="dialog" aria-label="Quick search">
        <div className="cmdk-input">
          <Search size={17} />
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey} placeholder="Go to a page, deck or action…" />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list">
          {items.length === 0 && <div className="cmdk-empty">Nothing found for “{q}”.</div>}
          {items.map((it, k) => {
            const head = it.group !== lastGroup ? <div className="cmdk-group" key={`g${k}`}>{it.group}</div> : null;
            lastGroup = it.group;
            const I = it.icon || Search;
            return [head, (
              <button key={k} className={`cmdk-item${k === i ? ' on' : ''}`} onMouseEnter={() => setI(k)} onClick={() => go(it)}>
                <span className="cmdk-ic"><I size={15} /></span>
                <span className="cmdk-label">{it.label}</span>
                {it.hint && <span className="cmdk-hint">{it.hint}</span>}
                {k === i && <CornerDownLeft size={13} className="cmdk-enter" />}
              </button>
            )];
          })}
        </div>
        <div className="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> anywhere</span></div>
      </div>
    </div>
  );
}
