import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X, Shuffle, Volume2, RotateCcw, Repeat, Keyboard, Trophy } from 'lucide-react';

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
function speak(text) {
  if (!canSpeak || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB'; u.rate = 0.9;
    window.speechSynthesis.speak(u);
  } catch (_) { /* ignore */ }
}

// Flashcards: flip, then mark "Still learning" or "Know it". Supports shuffle,
// showing the translation first, pronunciation, keyboard shortcuts and swipe.
// At the end of a round, students can go again with just the cards they
// still don't know.
export default function FlashcardDeck({ words, lang, langLabel, stillLearning, setStillLearning, onNext }) {
  const [order, setOrder] = useState(() => words.map(w => w.id));
  const [pos, setPos] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState({});
  const [reverse, setReverse] = useState(false);
  const [shuffled, setShuffled] = useState(false);
  const [done, setDone] = useState(false);
  const [anim, setAnim] = useState('');
  const touch = useRef(null);
  const byId = useMemo(() => Object.fromEntries(words.map(w => [w.id, w])), [words]);

  useEffect(() => { setOrder(words.map(w => w.id)); setPos(0); setFlipped(false); setDone(false); setKnown({}); }, [words]);

  const word = byId[order[pos]];
  const front = reverse ? (word?.[lang] || '') : word?.english;
  const back = reverse ? word?.english : (word?.[lang] || '');
  const frontLabel = reverse ? langLabel : 'English';
  const backLabel = reverse ? 'English' : langLabel;

  const knownCount = order.filter(id => known[id]).length;
  const learningCount = order.filter(id => stillLearning[id]).length;

  const go = useCallback(delta => {
    setFlipped(false);
    setPos(p => {
      const n = p + delta;
      if (n >= order.length) { setDone(true); return p; }
      return Math.max(0, n);
    });
  }, [order.length]);

  const mark = useCallback(knowIt => {
    const id = order[pos];
    if (id == null) return;
    setKnown(k => ({ ...k, [id]: knowIt }));
    setStillLearning(s => ({ ...s, [id]: !knowIt }));
    setAnim(knowIt ? 'out-right' : 'out-left');
    setTimeout(() => { setAnim(''); go(1); }, 180);
  }, [order, pos, go, setStillLearning]);

  useEffect(() => {
    function onKey(e) {
      if (done || /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setFlipped(f => !f); }
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === '1') mark(false);
      else if (e.key === '2') mark(true);
      else if (e.key.toLowerCase() === 'p') speak(word?.english);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, mark, done, word]);

  function toggleShuffle() {
    const ids = words.map(w => w.id);
    setOrder(shuffled ? ids : shuffle(ids));
    setShuffled(s => !s); setPos(0); setFlipped(false); setDone(false);
  }

  function restart(onlyLearning) {
    const ids = onlyLearning ? order.filter(id => stillLearning[id]) : words.map(w => w.id);
    setOrder(shuffled ? shuffle(ids) : ids);
    setPos(0); setFlipped(false); setDone(false);
    if (!onlyLearning) setKnown({});
  }

  function onTouchStart(e) { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; }
  function onTouchEnd(e) {
    if (!touch.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.current.x; const dy = t.clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (flipped) mark(dx > 0); else go(dx < 0 ? 1 : -1);
    }
  }

  if (!words.length) return <div className="ct-empty">No words added to this set yet — ask your teacher.</div>;

  if (done) {
    const left = order.filter(id => stillLearning[id]).length;
    return (
      <div className="vocab-single-wrap">
        <div className="fc-done card">
          <div className="auth-icon ok"><Trophy size={24} strokeWidth={2} /></div>
          <h3 style={{ margin: '0 0 4px' }}>Round complete</h3>
          <p className="card-sub" style={{ margin: '0 0 14px' }}>{order.length} card{order.length === 1 ? '' : 's'} reviewed</p>
          <div className="fc-done-stats">
            <div className="ok"><strong>{order.length - left}</strong><span>Know it</span></div>
            <div className="bad"><strong>{left}</strong><span>Still learning</span></div>
          </div>
          <div className="fc-done-actions">
            {left > 0 && <button className="btn" onClick={() => restart(true)}><Repeat size={14} strokeWidth={2.2} /> Practise {left} again</button>}
            <button className="btn secondary" onClick={() => restart(false)}><RotateCcw size={14} strokeWidth={2.2} /> Restart all</button>
            {onNext && <button className="btn secondary" onClick={onNext}>Next: Reading <ArrowRight size={14} strokeWidth={2.2} /></button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="vocab-single-wrap">
      <div className="fc-toolbar">
        <div className="fc-counts">
          <span className="fc-count">{pos + 1}<em>/{order.length}</em></span>
          <span className="fc-pill ok"><Check size={11} strokeWidth={2.8} /> {knownCount}</span>
          <span className="fc-pill bad"><X size={11} strokeWidth={2.8} /> {learningCount}</span>
        </div>
        <div className="fc-tools">
          <button type="button" className={`fc-tool${shuffled ? ' on' : ''}`} onClick={toggleShuffle} title="Shuffle"><Shuffle size={14} strokeWidth={2.2} /><span>Shuffle</span></button>
          <button type="button" className={`fc-tool${reverse ? ' on' : ''}`} onClick={() => { setReverse(r => !r); setFlipped(false); }} title={`Show ${langLabel} first`}>
            <Repeat size={14} strokeWidth={2.2} /><span>{reverse ? `${langLabel} first` : 'English first'}</span>
          </button>
        </div>
      </div>
      <div className="vocab-progress-bar" style={{ marginBottom: 16 }}>
        <div className="vocab-progress-fill" style={{ width: `${((pos + 1) / order.length) * 100}%` }} />
      </div>

      <div className="vocab-flashcard-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div
          className={`vocab-flashcard fc-card${flipped ? ' flipped' : ''}${anim ? ` ${anim}` : ''}${word && stillLearning[word.id] ? ' learning' : ''}${word && known[word.id] ? ' known' : ''}`}
          onClick={() => setFlipped(f => !f)} role="button" tabIndex={0} aria-pressed={flipped}
          aria-label={flipped ? `${backLabel}: ${back}` : `${frontLabel}: ${front}`}
        >
          <div className="vocab-flashcard-inner">
            {[['front', frontLabel, front], ['back', backLabel, back]].map(([side, label, text]) => (
              <div key={side} className={`vocab-flashcard-face vocab-flashcard-${side}`}>
                <span className="vocab-flashcard-label">{label}</span>
                {canSpeak && (label === 'English') && (
                  <button type="button" className="fc-speak" onClick={e => { e.stopPropagation(); speak(word?.english); }} aria-label="Pronounce" title="Pronounce (P)">
                    <Volume2 size={16} strokeWidth={2.2} />
                  </button>
                )}
                <span className="vocab-flashcard-word">{text || <em className="fc-missing">Not translated yet</em>}</span>
                <span className="vocab-flashcard-hint">{side === 'front' ? 'Tap the card to see the answer' : 'Did you know it?'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="fc-actions">
        <button type="button" className="fc-nav" onClick={() => go(-1)} disabled={pos === 0} aria-label="Previous card"><ArrowLeft size={18} strokeWidth={2.2} /></button>
        {flipped ? (
          <>
            <button type="button" className="fc-mark bad" onClick={() => mark(false)}><X size={16} strokeWidth={2.6} /> Still learning</button>
            <button type="button" className="fc-mark ok" onClick={() => mark(true)}><Check size={16} strokeWidth={2.6} /> Know it</button>
          </>
        ) : (
          <button type="button" className="fc-mark show" onClick={() => setFlipped(true)}>Show answer</button>
        )}
        <button type="button" className="fc-nav" onClick={() => go(1)} aria-label="Next card"><ArrowRight size={18} strokeWidth={2.2} /></button>
      </div>
      <div className="fc-keys"><Keyboard size={12} strokeWidth={2.2} /> Space flip · 1 still learning · 2 know it · ← → move{canSpeak ? ' · P pronounce' : ''} · swipe on phones</div>
    </div>
  );
}
