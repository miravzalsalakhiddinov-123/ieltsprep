import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BookMarked, Lock, Check, ArrowLeft, ArrowRight, Download, Volume2, Pencil, Languages, PenLine, Eye, Trophy, Loader2, X, Sparkles, Layers, Shuffle, RotateCcw, ThumbsUp
} from 'lucide-react';
import { api } from '../api/client';
import { useTrial } from '../context/TrialContext';

const LANG_NAME = { uz: 'Uzbek', ru: 'Russian' };
const LANG_NATIVE = { uz: 'O‘zbekcha', ru: 'Русский' };

function speak(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    u.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* no speech on this device */ }
}
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

// Featured card on the Vocabulary page.
export function VocabBookCard() {
  const [d, setD] = useState(null);
  const navigate = useNavigate();
  useEffect(() => { api.vocabBook().then(setD).catch(() => {}); }, []);
  if (!d) return <div className="practice-card-skeleton" style={{ height: 150, marginBottom: 18 }} />;
  const done = d.done?.length || 0;
  const total = d.book.tests.length;
  return (
    <button className="vb-card" onClick={() => navigate('/vocabulary/book')}>
      <span className="vb-card-cover">
        <BookMarked size={26} strokeWidth={2} />
        <small>{total} tests</small>
      </span>
      <span className="vb-card-main">
        <span className="vb-card-kicker">Book · by {d.book.author.split('–')[0].trim()}</span>
        <strong>{d.book.title}</strong>
        <span className="vb-card-sub">
          {d.enrollment
            ? <>{done} of {total} tests finished · {d.examples} examples written · {LANG_NAME[d.enrollment.lang]} translations</>
            : <>{d.book.total_words.toLocaleString()} words in {total} tests. Write your own example for every word.</>}
        </span>
        {d.enrollment && <span className="vb-bar"><span style={{ width: `${(done / total) * 100}%` }} /></span>}
      </span>
      <span className="btn vb-card-btn">{d.enrollment ? (d.current ? `Continue Test ${d.current}` : 'Finished!') : 'Start the book'} <ArrowRight size={15} /></span>
    </button>
  );
}

// /vocabulary/book — choose a language once, then the 225-test checklist.
export default function VocabBook() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const trial = useTrial();
  const guestHint = trial.isGuest && trial.status ? (
    <div className="trial-hint" style={{ margin: '0 0 16px' }}>
      <Sparkles size={15} />
      <span><b>Free trial:</b> write examples for {trial.limit('vocab_book_words')} words from any test ({Math.max(0, trial.left('vocab_book_words'))} left). Sign up free to unlock all {d?.book?.total_words?.toLocaleString() || ''} words and the PDF downloads.</span>
      <button className="btn sm" onClick={() => navigate('/signup')}>Unlock the book</button>
    </div>
  ) : null;
  const load = () => api.vocabBook().then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  async function enroll() {
    setBusy(true); setError('');
    try { await api.vocabBookEnroll(pick); await load(); setPick(null); navigate('/vocabulary/book/1'); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }

  if (error && !d) return <div className="error-text">{error}</div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  const total = d.book.tests.length;

  if (!d.enrollment) {
    return (
      <div className="vb-page">
        <Link to="/vocabulary" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary</Link>
        <div className="vb-hero">
          <div className="vb-hero-cover"><BookMarked size={40} strokeWidth={1.8} /></div>
          <div>
            <div className="vb-kicker">{d.book.author}</div>
            <h1>{d.book.title}</h1>
            <p>{total} tests · {d.book.total_words.toLocaleString()} words and phrases from real IELTS texts, each with its translation.</p>
          </div>
        </div>
        {guestHint}
        <div className="vb-how">
          <div><span>1</span><b>Pick any test</b><small>Open any of the tests — you see the first word and its translation.</small></div>
          <div><span>2</span><b>Write your own example</b><small>Make a sentence with it. It isn’t marked — it’s your practice. The next word appears after you save.</small></div>
          <div><span>3</span><b>Flashcards & PDF</b><small>Revise the words you’ve written with flashcards. Finish a test to tick it and download it as a PDF.</small></div>
        </div>
        <div className="card vb-lang">
          <h3><Languages size={18} /> Choose the language of the translations</h3>
          <p>You’ll use this language for the whole book. Only your teacher can change it later.</p>
          <div className="vb-lang-options">
            {['uz', 'ru'].map(l => (
              <button key={l} className={`vb-lang-opt${pick === l ? ' on' : ''}`} onClick={() => setPick(l)}>
                <strong>{LANG_NATIVE[l]}</strong>
                <small>{l === 'uz' ? 'Known as – nomi bilan mashhur' : 'Known as – известный как'}</small>
              </button>
            ))}
          </div>
          {error && <div className="error-text">{error}</div>}
          <button className="btn vb-start" disabled={!pick || busy} onClick={enroll}>
            {busy ? <Loader2 className="spin" size={16} /> : null} Start the book{pick ? ` in ${LANG_NAME[pick]}` : ''} <ArrowRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  const done = new Set(d.done);
  return (
    <div className="vb-page">
      <Link to="/vocabulary" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary</Link>
      <div className="vb-hero compact">
        <div className="vb-hero-cover"><BookMarked size={34} strokeWidth={1.8} /></div>
        <div style={{ flex: 1 }}>
          <div className="vb-kicker">{d.book.author}</div>
          <h1>{d.book.title}</h1>
          <div className="vb-stats">
            <span><b>{done.size}</b> / {total} tests</span>
            <span><b>{d.examples.toLocaleString()}</b> examples written</span>
            <span className="vb-chip"><Languages size={12} /> {LANG_NAME[d.enrollment.lang]} translations</span>
          </div>
          <span className="vb-bar big"><span style={{ width: `${(done.size / total) * 100}%` }} /></span>
        </div>
        {d.current
          ? <button className="btn vb-continue" onClick={() => navigate(`/vocabulary/book/${d.current}`)}>{d.written[d.current] ? 'Continue' : 'Start'} Test {d.current} <ArrowRight size={16} /></button>
          : <span className="vb-finished"><Trophy size={18} /> Book finished!</span>}
      </div>

      {guestHint}
      {Object.keys(d.written).length > 0 && (
        <div className="card vb-cards-strip">
          <div className="vb-checklist-head">
            <h3><Layers size={17} /> Flashcards</h3>
            <span className="vb-legend">Only the words you’ve written examples for</span>
          </div>
          <div className="vb-cards-list">
            {Object.keys(d.written).map(Number).sort((a, c) => (done.has(a) - done.has(c)) || a - c).map(n => (
              <button key={n} className="vb-cards-chip" onClick={() => navigate(`/vocabulary/book/${n}/cards`)}>
                <Layers size={14} /> Test {n} <small>{d.written[n]} card{d.written[n] > 1 ? 's' : ''}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="card vb-checklist">
        <div className="vb-checklist-head">
          <h3>Progress checklist</h3>
          <span className="vb-legend"><i className="done" /> finished <i className="cur" /> in progress <i className="open" /> not started</span>
        </div>
        <div className="vb-grid">
          {d.book.tests.map((count, i) => {
            const n = i + 1;
            const w = d.written[n] || 0;
            const state = done.has(n) ? 'done' : w > 0 ? 'cur' : 'open';
            return (
              <button key={n} className={`vb-cell ${state}`}
                onClick={() => navigate(`/vocabulary/book/${n}`)}
                title={`Test ${n} · ${w}/${count} words`}>
                {state === 'done' ? <Check size={13} strokeWidth={3} /> : null}
                <span>{n}</span>
                {state === 'cur' && <em style={{ width: `${(w / count) * 100}%` }} />}
              </button>
            );
          })}
        </div>
        <p className="vb-note">Every test is open — start with any one you like. Inside a test, the next word appears after you write an example.</p>
      </div>
    </div>
  );
}

// /vocabulary/book/:n — the workbook page for one test.
export function VocabBookTest() {
  const { n } = useParams();
  const navigate = useNavigate();
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [editing, setEditing] = useState(null);     // word number being edited
  const [editText, setEditText] = useState('');
  const [justFinished, setJustFinished] = useState(false);
  const inputRef = useRef(null);
  const currentRef = useRef(null);

  useEffect(() => {
    setT(null); setError(''); setDraft(''); setJustFinished(false);
    api.vocabBookTest(n).then(setT).catch(e => setError(e.message));
  }, [n]);

  const current = useMemo(() => t && !t.finished ? t.words.find(w => !w.example) : null, [t]);
  useEffect(() => {
    if (!current) return;
    // keep the word they're on in view and ready to type
    setTimeout(() => {
      currentRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      inputRef.current?.focus({ preventScroll: true });
    }, 60);
  }, [current?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(w, text, isEdit = false) {
    setSaving(true); setSaveError('');
    try {
      const next = await api.vocabBookSave(n, w, text);
      if (!t.finished && next.finished) setJustFinished(true);
      setT(next);
      if (isEdit) setEditing(null); else setDraft('');
    } catch (e) { setSaveError(e.message); }
    setSaving(false);
  }
  function onKey(e, w) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (draft.trim()) save(w, draft); }
  }

  if (error) {
    return (
      <div className="vb-page">
        <Link to="/vocabulary/book" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary = Success</Link>
        <div className="card empty-state"><div className="empty-state-icon"><Lock size={22} /></div><div className="empty-state-title">{error}</div></div>
      </div>
    );
  }
  if (!t) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  const pct = (t.written / t.total) * 100;

  return (
    <div className="vb-page vb-test">
      <Link to="/vocabulary/book" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary = Success</Link>
      <div className="vb-test-head">
        <div>
          <h1>Test {t.n}</h1>
          <span className="vb-test-sub">{t.written} of {t.total} words · {LANG_NAME[t.lang]} translations</span>
        </div>
        {t.written > 0 && !t.finished && (
          <div className="row-actions">
            <button className="btn secondary" onClick={() => navigate(`/vocabulary/book/${t.n}/cards`)}><Layers size={15} /> Flashcards ({t.written})</button>
          </div>
        )}
        {t.finished && (
          <div className="row-actions">
            <button className="btn secondary" onClick={() => navigate(`/vocabulary/book/${t.n}/cards`)}><Layers size={15} /> Flashcards</button>
            <a className="btn secondary" href={api.vocabBookPdfUrl(t.n)}><Download size={15} /> Download PDF</a>
            {t.next_test && <button className="btn" onClick={() => navigate(`/vocabulary/book/${t.next_test}`)}>Test {t.next_test} <ArrowRight size={15} /></button>}
          </div>
        )}
      </div>
      <span className="vb-bar big sticky"><span style={{ width: `${pct}%` }} /></span>

      {justFinished && (
        <div className="vb-done-banner">
          <Trophy size={22} />
          <div><strong>Test {t.n} finished — all {t.total} words have your examples!</strong><span>It’s ticked in your checklist. Now revise the words with flashcards, or download the test as a PDF.</span></div>
          <button className="btn" onClick={() => navigate(`/vocabulary/book/${t.n}/cards`)}><Layers size={15} /> Flashcards</button>
          <a className="btn secondary" href={api.vocabBookPdfUrl(t.n)}><Download size={15} /> PDF</a>
        </div>
      )}

      <div className="card vb-table">
        <div className="vb-row vb-row-head"><span>#</span><span>Word · translation</span><span>My example</span></div>
        {t.words.map(w => {
          const isCur = current && w.n === current.n;
          if (isCur) {
            return (
              <div key={w.n} className="vb-row current" ref={currentRef}>
                <span className="vb-n">{w.n}</span>
                <span className="vb-word">
                  <b onClick={() => inputRef.current?.focus()}>{w.en}</b>
                  {canSpeak && <button className="vb-say" onClick={() => speak(w.en)} title="Listen"><Volume2 size={14} /></button>}
                  <small>{w.tr}</small>
                </span>
                <span className="vb-ex">
                  <textarea ref={inputRef} className="input" rows={2} value={draft} maxLength={600}
                    onChange={e => { setDraft(e.target.value); setSaveError(''); }} onKeyDown={e => onKey(e, w.n)}
                    placeholder={`Write your own sentence with “${w.en}”…`} />
                  <span className="vb-ex-foot">
                    <small>{saveError ? <span className="vb-err">{saveError}</span> : 'Enter to save · Shift+Enter for a new line'}</small>
                    <button className="btn sm" disabled={!draft.trim() || saving} onClick={() => save(w.n, draft)}>
                      {saving ? <Loader2 className="spin" size={14} /> : <PenLine size={14} />} Save & next
                    </button>
                  </span>
                </span>
              </div>
            );
          }
          return (
            <div key={w.n} className="vb-row">
              <span className="vb-n">{w.n}</span>
              <span className="vb-word">
                <b>{w.en}</b>
                {canSpeak && <button className="vb-say" onClick={() => speak(w.en)} title="Listen"><Volume2 size={13} /></button>}
                <small>{w.tr}</small>
              </span>
              {editing === w.n ? (
                <span className="vb-ex">
                  <textarea className="input" rows={2} autoFocus value={editText} maxLength={600} onChange={e => setEditText(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(w.n, editText, true); } if (e.key === 'Escape') setEditing(null); }} />
                  <span className="vb-ex-foot">
                    <small>{saveError ? <span className="vb-err">{saveError}</span> : 'Enter to save · Esc to cancel'}</small>
                    <span className="row-actions">
                      <button className="cadm-mini" onClick={() => setEditing(null)} title="Cancel"><X size={13} /></button>
                      <button className="btn sm" disabled={saving} onClick={() => save(w.n, editText, true)}>Save</button>
                    </span>
                  </span>
                </span>
              ) : (
                <span className="vb-ex done">
                  <span>{w.example}</span>
                  <button className="vb-edit" onClick={() => { setEditing(w.n); setEditText(w.example); setSaveError(''); }} title="Edit"><Pencil size={13} /></button>
                </span>
              )}
            </div>
          );
        })}
        {t.hidden > 0 && (
          <div className="vb-locked">
            <Lock size={15} />
            <span><b>{t.hidden} more word{t.hidden > 1 ? 's' : ''}</b> — the next one appears as soon as you save an example for the word above.</span>
          </div>
        )}
      </div>
      {t.finished && !justFinished && (
        <p className="vb-note"><Eye size={13} /> Finished {t.completed_at ? new Date(t.completed_at).toLocaleDateString() : ''} — you can still edit your examples.</p>
      )}
    </div>
  );
}

// /vocabulary/book/:n/cards — flashcards for one test, made only of the words
// the student has already written an example for.
export function VocabBookCards() {
  const { n } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [deck, setDeck] = useState([]);
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const [side, setSide] = useState('en');           // which side faces up first: en | tr
  const [known, setKnown] = useState(() => new Set());
  const [learning, setLearning] = useState(() => new Set());
  const [drag, setDrag] = useState(null);           // { x0, dx } while swiping the card
  const [fly, setFly] = useState(null);             // 'left' | 'right' card leaving animation
  const [round, setRound] = useState(1);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    api.vocabBookCards(n).then(r => { setD(r); setDeck(r.cards); }).catch(e => setError(e.message));
  }, [n]);

  const card = deck[i];
  const go = useCallback((dir) => {
    setFlip(false);
    setI(x => {
      const nx = x + dir;
      if (nx >= deck.length) { setFinished(true); return x; }
      return Math.max(0, nx);
    });
  }, [deck.length]);
  const mark = useCallback((ok) => {
    if (!card || fly) return;
    setKnown(k => { const s2 = new Set(k); ok ? s2.add(card.n) : s2.delete(card.n); return s2; });
    setLearning(k => { const s2 = new Set(k); ok ? s2.delete(card.n) : s2.add(card.n); return s2; });
    setFly(ok ? 'right' : 'left');
    setTimeout(() => { setFly(null); go(1); }, 260);
  }, [card, go, fly]);

  useEffect(() => {
    function onKey(e) {
      if (finished || !card || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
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
    const base = onlyMissed ? d.cards.filter(c => !known.has(c.n)) : d.cards;
    setDeck(base.length ? base : d.cards); setI(0); setFlip(false); setFinished(false); setRound(r => r + 1);
    if (!onlyMissed) { setKnown(new Set()); setLearning(new Set()); }
  }
  function shuffle() {
    const a = [...deck];
    for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; }
    setDeck(a); setI(0); setFlip(false); setFinished(false);
  }

  const back = <Link to={`/vocabulary/book/${n}`} className="tr-back icon-text"><ArrowLeft size={15} /> Test {n}</Link>;
  if (error) return <div className="vb-page">{back}<div className="card empty-state"><div className="empty-state-icon"><Lock size={22} /></div><div className="empty-state-title">{error}</div></div></div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 300 }} />;
  if (!d.cards.length) {
    return (
      <div className="vb-page">{back}
        <div className="card empty-state">
          <div className="empty-state-icon"><Layers size={22} /></div>
          <div className="empty-state-title">No flashcards yet</div>
          <div className="empty-state-sub">Write examples in Test {n} first — every word you write an example for becomes a flashcard.</div>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => navigate(`/vocabulary/book/${n}`)}><PenLine size={15} /> Write examples</button>
        </div>
      </div>
    );
  }
  const missed = d.cards.filter(c => !known.has(c.n)).length;
  const say = (e) => { e.stopPropagation(); speak(card.en); };
  const enFace = (big) => (
    <>
      <b className={`vbf-word${big ? '' : ' sm'}`}>{card?.en}</b>
      {canSpeak && <span role="button" tabIndex={0} className="vbf-say" onClick={say} title="Listen"><Volume2 size={17} /></span>}
    </>
  );
  // swipe: right = I know it, left = still learning
  const onDown = e => { if (e.pointerType === 'mouse') return; setDrag({ x0: e.clientX, dx: 0 }); };
  const onMove = e => { if (drag) setDrag(g => ({ ...g, dx: e.clientX - g.x0 })); };
  const onUp = () => {
    if (!drag) return;
    const dx = drag.dx; setDrag(null);
    if (dx > 90) mark(true); else if (dx < -90) mark(false);
  };
  const dx = drag?.dx || 0;
  const cardStyle = fly ? undefined : dx ? { transform: `translateX(${dx}px) rotate(${dx / 18}deg)`, transition: 'none' } : undefined;
  const left = deck.length - i;

  return (
    <div className="vb-page vbf">
      {back}
      <div className="vbf-head">
        <div>
          <span className="vbf-kicker"><Layers size={14} /> Flashcards</span>
          <h1>Test {n}</h1>
          <span className="vb-test-sub">{d.cards.length} word{d.cards.length > 1 ? 's' : ''} you’ve written examples for{!d.finished ? ` · ${d.total - d.written} more to write` : ''}</span>
        </div>
        <div className="row-actions">
          <div className="seg-tabs small">
            <button className={`seg-tab${side === 'en' ? ' active' : ''}`} onClick={() => { setSide('en'); setFlip(false); }}>English first</button>
            <button className={`seg-tab${side === 'tr' ? ' active' : ''}`} onClick={() => { setSide('tr'); setFlip(false); }}>{LANG_NAME[d.lang]} first</button>
          </div>
          <button className="btn secondary sm" onClick={shuffle}><Shuffle size={14} /> Shuffle</button>
        </div>
      </div>

      <div className="vbf-stats">
        <span className="vbf-stat know"><ThumbsUp size={14} /> <b>{known.size}</b> know</span>
        <span className="vbf-stat learn"><RotateCcw size={14} /> <b>{learning.size}</b> learning</span>
        <span className="vbf-stat left"><Layers size={14} /> <b>{finished ? 0 : left}</b> left</span>
        <span className="vbf-round">Round {round}</span>
      </div>

      {finished ? (
        <div className="card vbf-done">
          <div className="vbf-done-ring">
            <svg viewBox="0 0 120 120" width="120" height="120">
              <circle cx="60" cy="60" r="52" fill="none" stroke="var(--surface-alt)" strokeWidth="10" />
              <circle cx="60" cy="60" r="52" fill="none" stroke="var(--ok)" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={`${(2 * Math.PI * 52 * (d.cards.length - missed)) / d.cards.length} 999`} transform="rotate(-90 60 60)" />
            </svg>
            <span><b>{d.cards.length - missed}</b>/{d.cards.length}</span>
          </div>
          <h3>{missed === 0 ? 'Perfect round — you know them all!' : `Round ${round} done!`}</h3>
          <p>{missed === 0 ? 'Write examples for more words to grow this deck.' : `${missed} word${missed > 1 ? 's' : ''} still to learn. Go again with just those?`}</p>
          <div className="row-actions" style={{ justifyContent: 'center' }}>
            {missed > 0 && missed < d.cards.length && <button className="btn" onClick={() => restart(true)}><RotateCcw size={15} /> Practise the {missed} I missed</button>}
            <button className={`btn${missed > 0 && missed < d.cards.length ? ' secondary' : ''}`} onClick={() => restart(false)}><RotateCcw size={15} /> Start again</button>
            {!d.finished && <button className="btn secondary" onClick={() => navigate(`/vocabulary/book/${n}`)}><PenLine size={15} /> Write more examples</button>}
          </div>
        </div>
      ) : (
        <>
          <div className="vbf-progress"><span style={{ width: `${((i + (flip ? 0.5 : 0)) / deck.length) * 100}%` }} /></div>
          <div className="vbf-stage">
            {left > 2 && <span className="vbf-ghost g2" />}
            {left > 1 && <span className="vbf-ghost g1" />}
            <div key={`${round}-${i}`} className={`vbf-card${flip ? ' flipped' : ''}${fly ? ` fly-${fly}` : ''}`} style={cardStyle}
              role="button" tabIndex={0} aria-label="Flip card"
              onClick={() => { if (!dx) setFlip(f => !f); }}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
              {dx > 40 && <span className="vbf-stamp know">I know it</span>}
              {dx < -40 && <span className="vbf-stamp learn">Still learning</span>}
              <span className="vbf-inner">
                <span className="vbf-face front">
                  <span className="vbf-top"><span className="vbf-pill">{side === 'en' ? 'English' : LANG_NAME[d.lang]}</span><span className="vbf-num">#{card?.n}</span></span>
                  <span className="vbf-center">{side === 'en' ? enFace(true) : <b className="vbf-word tr">{card?.tr}</b>}</span>
                  <small className="vbf-tap">Tap to flip · Space</small>
                </span>
                <span className="vbf-face back">
                  <span className="vbf-top"><span className="vbf-pill alt">{side === 'en' ? LANG_NAME[d.lang] : 'English'}</span><span className="vbf-num">#{card?.n}</span></span>
                  <span className="vbf-center">
                    {side === 'en' ? <><span className="vbf-en-small">{card?.en}</span><b className="vbf-word tr">{card?.tr}</b></> : enFace(false)}
                    <span className="vbf-ex"><em>Your example</em>“{card?.example}”</span>
                  </span>
                </span>
              </span>
            </div>
          </div>
          <div className="vbf-actions">
            <button className="vbf-nav" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous"><ArrowLeft size={18} /></button>
            <button className="vbf-btn learn" onClick={() => mark(false)}><RotateCcw size={17} /><span>Still learning</span><kbd>1</kbd></button>
            <button className="vbf-btn know" onClick={() => mark(true)}><ThumbsUp size={17} /><span>I know it</span><kbd>2</kbd></button>
            <button className="vbf-nav" onClick={() => go(1)} aria-label="Next"><ArrowRight size={18} /></button>
          </div>
          <p className="vbf-hint">Keyboard: Space flip · 1 still learning · 2 know it · ← → move. On a phone, swipe the card.</p>
        </>
      )}
    </div>
  );
}
