import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw, ThumbsUp, Shuffle, Volume2, Layers } from 'lucide-react';

export function speak(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB'; u.rate = 0.9;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  } catch { /* no speech on this device */ }
}
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

const shuffled = a => { const b = [...a]; for (let k = b.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [b[k], b[j]] = [b[j], b[k]]; } return b; };

// A compact flashcard player.
// cards: [{ id, en, tr, example? }]; trLabel: name of the translation language.
// onRoundEnd({ known: [id], learning: [id] }) is called when a round finishes.
export default function Flashcards({ cards, trLabel = 'Translation', exampleLabel = 'Example', onRoundEnd, extraActions }) {
  const [deck, setDeck] = useState(cards);
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const [side, setSide] = useState('en');
  const [known, setKnown] = useState(() => new Set());
  const [learning, setLearning] = useState(() => new Set());
  const [drag, setDrag] = useState(null);
  const [fly, setFly] = useState(null);
  const [round, setRound] = useState(1);
  const [finished, setFinished] = useState(false);

  useEffect(() => { setDeck(cards); setI(0); setFinished(false); setFlip(false); }, [cards]);

  const card = deck[i];
  const go = useCallback(dir => {
    setFlip(false);
    setI(x => {
      const nx = x + dir;
      if (nx >= deck.length) { setFinished(true); return x; }
      return Math.max(0, nx);
    });
  }, [deck.length]);
  const mark = useCallback(ok => {
    if (!card || fly) return;
    setKnown(k => { const s = new Set(k); ok ? s.add(card.id) : s.delete(card.id); return s; });
    setLearning(k => { const s = new Set(k); ok ? s.delete(card.id) : s.add(card.id); return s; });
    setFly(ok ? 'right' : 'left');
    setTimeout(() => { setFly(null); go(1); }, 240);
  }, [card, go, fly]);

  useEffect(() => {
    if (finished && onRoundEnd) onRoundEnd({ known: [...known], learning: [...learning] });
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKey(e) {
      if (finished || !card || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setFlip(f => !f); }
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === '1') mark(false);
      else if (e.key === '2') mark(true);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, finished, go, mark]);

  function restart(onlyMissed) {
    const base = onlyMissed ? cards.filter(c => !known.has(c.id)) : cards;
    setDeck(base.length ? base : cards); setI(0); setFlip(false); setFinished(false); setRound(r => r + 1);
    if (!onlyMissed) { setKnown(new Set()); setLearning(new Set()); }
  }

  if (!cards.length) return null;
  const missed = cards.filter(c => !known.has(c.id)).length;
  const left = deck.length - i;
  const dx = drag?.dx || 0;
  const style = fly ? undefined : dx ? { transform: `translateX(${dx}px) rotate(${dx / 20}deg)`, transition: 'none' } : undefined;
  const onDown = e => { if (e.pointerType === 'mouse') return; setDrag({ x0: e.clientX, dx: 0 }); };
  const onMove = e => { if (drag) setDrag(g => ({ ...g, dx: e.clientX - g.x0 })); };
  const onUp = () => { if (!drag) return; const d = drag.dx; setDrag(null); if (d > 80) mark(true); else if (d < -80) mark(false); };
  const say = e => { e.stopPropagation(); speak(card.en); };
  const en = (cls = '') => (
    <span className="fk-enrow">
      <b className={`fk-word ${cls}`}>{card?.en}</b>
      {canSpeak && <span role="button" tabIndex={0} className="fk-say" onClick={say} title="Listen"><Volume2 size={15} /></span>}
    </span>
  );

  return (
    <div className="fc">
      <div className="fk-bar">
        <div className="seg-tabs small">
          <button className={`seg-tab${side === 'en' ? ' active' : ''}`} onClick={() => { setSide('en'); setFlip(false); }}>English first</button>
          <button className={`seg-tab${side === 'tr' ? ' active' : ''}`} onClick={() => { setSide('tr'); setFlip(false); }}>{trLabel} first</button>
        </div>
        <span className="fk-counts">
          <span className="ok"><ThumbsUp size={12} /> {known.size}</span>
          <span className="warn"><RotateCcw size={12} /> {learning.size}</span>
          <span><Layers size={12} /> {finished ? 0 : left}</span>
        </span>
        <button className="cadm-mini" title="Shuffle" onClick={() => { setDeck(shuffled(deck)); setI(0); setFlip(false); setFinished(false); }}><Shuffle size={14} /></button>
      </div>

      {finished ? (
        <div className="fk-done">
          <div className="fk-ring">
            <svg viewBox="0 0 80 80" width="80" height="80">
              <circle cx="40" cy="40" r="34" fill="none" stroke="var(--surface-alt)" strokeWidth="8" />
              <circle cx="40" cy="40" r="34" fill="none" stroke="var(--ok)" strokeWidth="8" strokeLinecap="round"
                strokeDasharray={`${(2 * Math.PI * 34 * (cards.length - missed)) / cards.length} 999`} transform="rotate(-90 40 40)" />
            </svg>
            <span><b>{cards.length - missed}</b>/{cards.length}</span>
          </div>
          <strong>{missed === 0 ? 'Perfect — you know them all!' : `Round ${round} done`}</strong>
          <p>{missed === 0 ? 'Try the quiz to check your spelling too.' : `${missed} word${missed > 1 ? 's' : ''} still to learn.`}</p>
          <div className="row-actions" style={{ justifyContent: 'center' }}>
            {missed > 0 && missed < cards.length && <button className="btn sm" onClick={() => restart(true)}><RotateCcw size={14} /> Practise the {missed} I missed</button>}
            <button className={`btn sm${missed > 0 && missed < cards.length ? ' secondary' : ''}`} onClick={() => restart(false)}><RotateCcw size={14} /> Start again</button>
            {extraActions}
          </div>
        </div>
      ) : (
        <>
          <div className="fk-progress"><span style={{ width: `${((i + (flip ? 0.5 : 0)) / deck.length) * 100}%` }} /></div>
          <div className="fk-stage">
            {left > 1 && <span className="fk-ghost" />}
            <div key={`${round}-${i}`} className={`fk-card${flip ? ' flipped' : ''}${fly ? ` fly-${fly}` : ''}`} style={style}
              role="button" tabIndex={0} aria-label="Flip card"
              onClick={() => { if (!dx) setFlip(f => !f); }}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
              {dx > 36 && <span className="fk-stamp ok">Know it</span>}
              {dx < -36 && <span className="fk-stamp warn">Learning</span>}
              <span className="fk-inner">
                <span className="fk-face front">
                  <span className="fk-pill">{side === 'en' ? 'English' : trLabel}</span>
                  <span className="fk-center">{side === 'en' ? en() : <b className="fk-word">{card?.tr}</b>}</span>
                  <small className="fk-tap">Tap to flip</small>
                </span>
                <span className="fk-face back">
                  <span className="fk-pill alt">{side === 'en' ? trLabel : 'English'}</span>
                  <span className="fk-center">
                    {side === 'en' ? <><span className="fk-small">{card?.en}</span><b className="fk-word tr">{card?.tr}</b></> : <>{en('sm')}<span className="fk-small">{card?.tr}</span></>}
                    {card?.example && <span className="fk-ex"><em>{exampleLabel}</em>{card.example}</span>}
                  </span>
                </span>
              </span>
            </div>
          </div>
          <div className="fk-actions">
            <button className="fk-nav" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous"><ArrowLeft size={16} /></button>
            <button className="fk-btn warn" onClick={() => mark(false)}><RotateCcw size={15} /> Still learning <kbd>1</kbd></button>
            <button className="fk-btn ok" onClick={() => mark(true)}><ThumbsUp size={15} /> I know it <kbd>2</kbd></button>
            <button className="fk-nav" onClick={() => go(1)} aria-label="Next"><ArrowRight size={16} /></button>
          </div>
          <p className="fk-hint">Space — flip · 1 / 2 — mark · ← → — move · on a phone, swipe</p>
        </>
      )}
    </div>
  );
}
