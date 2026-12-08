import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BookMarked, Lock, Check, ArrowLeft, ArrowRight, Download, Volume2, Pencil, Languages, PenLine, Eye, Trophy, Loader2, X, Sparkles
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
      <span><b>Free trial:</b> the first {trial.limit('vocab_book_words')} words of Test 1 ({Math.max(0, trial.left('vocab_book_words'))} left). Sign up free to unlock all {d?.book?.total_words?.toLocaleString() || ''} words and the PDF downloads.</span>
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
          <div><span>1</span><b>One word at a time</b><small>Open a test — you see the first word and its translation.</small></div>
          <div><span>2</span><b>Write your own example</b><small>Make a sentence with it. It isn’t marked — it’s your practice. The next word appears after you save.</small></div>
          <div><span>3</span><b>Finish & download</b><small>When every word has an example the test is ticked, and you can download it as a PDF.</small></div>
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
      <div className="card vb-checklist">
        <div className="vb-checklist-head">
          <h3>Progress checklist</h3>
          <span className="vb-legend"><i className="done" /> finished <i className="cur" /> current <i className="lock" /> locked</span>
        </div>
        <div className="vb-grid">
          {d.book.tests.map((count, i) => {
            const n = i + 1;
            const state = done.has(n) ? 'done' : n === d.current ? 'cur' : 'lock';
            const w = d.written[n] || 0;
            return (
              <button key={n} className={`vb-cell ${state}`} disabled={state === 'lock'}
                onClick={() => navigate(`/vocabulary/book/${n}`)}
                title={state === 'lock' ? `Test ${n} — opens after Test ${n - 1}` : `Test ${n} · ${w}/${count} words`}>
                {state === 'done' ? <Check size={13} strokeWidth={3} /> : state === 'lock' ? null : null}
                <span>{n}</span>
                {state === 'cur' && w > 0 && <em style={{ width: `${(w / count) * 100}%` }} />}
              </button>
            );
          })}
        </div>
        <p className="vb-note">Tests open one after another — finish one to unlock the next.</p>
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
        {t.finished && (
          <div className="row-actions">
            <a className="btn secondary" href={api.vocabBookPdfUrl(t.n)}><Download size={15} /> Download PDF</a>
            {t.next_test && <button className="btn" onClick={() => navigate(`/vocabulary/book/${t.next_test}`)}>Test {t.next_test} <ArrowRight size={15} /></button>}
          </div>
        )}
      </div>
      <span className="vb-bar big sticky"><span style={{ width: `${pct}%` }} /></span>

      {justFinished && (
        <div className="vb-done-banner">
          <Trophy size={22} />
          <div><strong>Test {t.n} finished — all {t.total} words have your examples!</strong><span>It’s ticked in your checklist. Download it as a PDF to keep or send.</span></div>
          <a className="btn" href={api.vocabBookPdfUrl(t.n)}><Download size={15} /> PDF</a>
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
