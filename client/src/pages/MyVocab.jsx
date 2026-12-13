import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Plus, Layers, ArrowLeft, Pencil, Trash2, Check, X, Loader2, ClipboardList, PenLine, Search, ListPlus, Trophy, Volume2, Download
} from 'lucide-react';
import { api } from '../api/client';
import Flashcards, { speak, canSpeak } from '../components/vocab/Flashcards';
import VocabQuiz from '../components/vocab/VocabQuiz';

export const DECK_COLORS = { violet: '#7c3aed', blue: '#2563eb', teal: '#0d9488', amber: '#d97706', rose: '#e11d48', green: '#16a34a' };

// "My flashcards" block on the Vocabulary page.
export function MyDecksSection() {
  const [decks, setDecks] = useState(null);
  const [results, setResults] = useState({});
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    api.myDecks().then(setDecks).catch(() => setDecks([]));
    api.vocabQuizResults().then(setResults).catch(() => {});
  }, []);

  async function create(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setError('');
    try { const d = await api.createDeck(title.trim()); navigate(`/vocabulary/my/${d.id}`); }
    catch (err) { setError(err.message); }
  }

  return (
    <section className="vh-section">
      <div className="vh-section-head">
        <h2><Layers size={17} /> My flashcards</h2>
        {!creating && <button className="btn sm" onClick={() => setCreating(true)}><Plus size={14} /> New deck</button>}
      </div>
      {creating && (
        <form className="md-new" onSubmit={create}>
          <input className="input" autoFocus maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="Deck name, e.g. Environment words" />
          <button className="btn sm" type="submit" disabled={!title.trim()}>Create</button>
          <button className="cadm-mini" type="button" onClick={() => { setCreating(false); setTitle(''); }}><X size={14} /></button>
          {error && <span className="error-text">{error}</span>}
        </form>
      )}
      {decks === null ? <div className="practice-card-skeleton" style={{ height: 70 }} /> : decks.length === 0 ? (
        <div className="md-empty">
          <ListPlus size={18} />
          <span>Make your own decks of words to learn — or press <b>+ Add to my cards</b> on any word list in a course.</span>
        </div>
      ) : (
        <div className="md-grid">
          {decks.map(d => {
            const r = results[`deck:${d.id}`];
            return (
              <button key={d.id} className="md-deck" style={{ '--deck': DECK_COLORS[d.color] || DECK_COLORS.violet }} onClick={() => navigate(`/vocabulary/my/${d.id}`)}>
                <span className="md-deck-title">{d.title}</span>
                <span className="md-deck-meta">
                  <span>{d.cards} card{d.cards === 1 ? '' : 's'}</span>
                  {d.cards > 0 && <span className="ok">{d.known} known</span>}
                  {r && <span><Trophy size={11} /> {r.best_pct}%</span>}
                </span>
                {d.cards > 0 && <span className="md-deck-bar"><span style={{ width: `${(d.known / d.cards) * 100}%` }} /></span>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CardRow({ card, onSaved, onDeleted }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(card);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { onSaved(await api.updateCard(card.id, { en: f.en, tr: f.tr, example: f.example || '' })); setEdit(false); }
    catch (e) { alert(e.message); }
    setBusy(false);
  }
  if (edit) {
    return (
      <div className="md-row editing">
        <input className="input" value={f.en} onChange={e => setF({ ...f, en: e.target.value })} placeholder="Word" />
        <input className="input" value={f.tr} onChange={e => setF({ ...f, tr: e.target.value })} placeholder="Translation" />
        <input className="input wide" value={f.example || ''} onChange={e => setF({ ...f, example: e.target.value })} placeholder="Example (optional)" />
        <span className="md-row-actions">
          <button className="cadm-mini" onClick={save} disabled={busy || !f.en.trim() || !f.tr.trim()} title="Save"><Check size={14} /></button>
          <button className="cadm-mini" onClick={() => { setEdit(false); setF(card); }} title="Cancel"><X size={14} /></button>
        </span>
      </div>
    );
  }
  return (
    <div className={`md-row${card.known ? ' known' : ''}`}>
      <span className="md-en"><b>{card.en}</b>{canSpeak && <button className="md-say" onClick={() => speak(card.en)} title="Listen"><Volume2 size={12} /></button>}</span>
      <span className="md-tr">{card.tr}</span>
      <span className="md-ex">{card.example || <i>—</i>}</span>
      <span className="md-row-actions">
        {card.known && <span className="md-known" title="You marked this word as known"><Check size={12} /></span>}
        <button className="cadm-mini" onClick={() => setEdit(true)} title="Edit"><Pencil size={13} /></button>
        <button className="cadm-mini" onClick={async () => { if (confirm(`Delete “${card.en}”?`)) { await api.deleteCard(card.id); onDeleted(card.id); } }} title="Delete"><Trash2 size={13} /></button>
      </span>
    </div>
  );
}

// Parses pasted lines: "word — translation — example" (also -, :, tab, ;)
function parseBulk(text) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const parts = l.split(/\s+[—–-]\s+|\t|\s*;\s*|\s*=\s*|:\s+/).map(s => s.trim()).filter(Boolean);
    return { en: parts[0] || '', tr: parts[1] || '', example: parts.slice(2).join(' — ') };
  }).filter(c => c.en && c.tr);
}

// /vocabulary/my/:id — one of my decks: cards, flashcards and a test.
export default function DeckPage() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'cards';
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [f, setF] = useState({ en: '', tr: '', example: '' });
  const [bulk, setBulk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [renaming, setRenaming] = useState(null);

  const load = () => api.myDeck(id).then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTab = t => setSp(t === 'cards' ? {} : { tab: t }, { replace: true });
  const cards = d?.cards || [];
  // only rebuild the flashcard deck when the words change (not when "known" flags do)
  const sig = cards.map(c => `${c.id}\u0001${c.en}\u0001${c.tr}\u0001${c.example || ''}`).join('\u0002');
  const fcCards = useMemo(() => cards.map(c => ({ id: c.id, en: c.en, tr: c.tr, example: c.example })), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = q.trim() ? cards.filter(c => `${c.en} ${c.tr} ${c.example || ''}`.toLowerCase().includes(q.trim().toLowerCase())) : cards;

  async function add(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      const r = await api.addCards(id, [f]);
      if (r.skipped) setMsg('That word is already in this deck.');
      setF({ en: '', tr: '', example: '' });
      await load();
      document.getElementById('md-add-en')?.focus();
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  }
  async function addBulk() {
    const list = parseBulk(bulk);
    if (!list.length) { setMsg('Write one word per line: word — translation — example'); return; }
    setBusy(true); setMsg('');
    try {
      const r = await api.addCards(id, list);
      setMsg(`Added ${r.added.length} card${r.added.length === 1 ? '' : 's'}${r.skipped ? ` · ${r.skipped} already in the deck` : ''}.`);
      setBulk(null); await load();
    } catch (err) { setMsg(err.message); }
    setBusy(false);
  }

  if (error) return <div className="vb-page"><Link to="/vocabulary" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary</Link><div className="card empty-state"><div className="empty-state-title">{error}</div></div></div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 260 }} />;
  const known = cards.filter(c => c.known).length;

  return (
    <div className="vb-page md-page" style={{ '--deck': DECK_COLORS[d.color] || DECK_COLORS.violet }}>
      <Link to="/vocabulary" className="tr-back icon-text"><ArrowLeft size={15} /> Vocabulary</Link>
      <div className="md-head">
        <span className="md-head-dot" />
        {renaming !== null ? (
          <form className="md-rename" onSubmit={async e => { e.preventDefault(); if (!renaming.trim()) return; await api.updateDeck(id, { title: renaming.trim() }); setRenaming(null); load(); }}>
            <input className="input" autoFocus value={renaming} maxLength={80} onChange={e => setRenaming(e.target.value)} />
            <button className="cadm-mini" type="submit"><Check size={14} /></button>
            <button className="cadm-mini" type="button" onClick={() => setRenaming(null)}><X size={14} /></button>
          </form>
        ) : (
          <h1>{d.title} <button className="cadm-mini" onClick={() => setRenaming(d.title)} title="Rename"><Pencil size={13} /></button></h1>
        )}
        <span className="md-head-meta">{cards.length} card{cards.length === 1 ? "" : "s"} · {known} known</span>
        <span className="md-colors">
          {Object.entries(DECK_COLORS).map(([k, v]) => (
            <button key={k} className={d.color === k ? 'on' : ''} style={{ background: v }} title={k} onClick={async () => { await api.updateDeck(id, { color: k }); load(); }} />
          ))}
        </span>
        {cards.length > 0 && <a className="cadm-mini" title="Download as PDF" href={api.deckPdfUrl(id)}><Download size={14} /></a>}
        <button className="cadm-mini danger" title="Delete deck" onClick={async () => { if (confirm(`Delete the deck “${d.title}” and all its cards?`)) { await api.deleteDeck(id); navigate('/vocabulary'); } }}><Trash2 size={14} /></button>
      </div>

      <div className="seg-tabs md-tabs">
        <button className={`seg-tab${tab === 'cards' ? ' active' : ''}`} onClick={() => setTab('cards')}><ClipboardList size={14} /> Cards</button>
        <button className={`seg-tab${tab === 'study' ? ' active' : ''}`} onClick={() => setTab('study')} disabled={!cards.length}><Layers size={14} /> Flashcards</button>
        <button className={`seg-tab${tab === 'test' ? ' active' : ''}`} onClick={() => setTab('test')} disabled={cards.length < 2}><PenLine size={14} /> Test</button>
      </div>

      {tab === 'cards' && (
        <>
          <form className="card md-add" onSubmit={add}>
            <input id="md-add-en" className="input" value={f.en} maxLength={200} onChange={e => setF({ ...f, en: e.target.value })} placeholder="English word or phrase" />
            <input className="input" value={f.tr} maxLength={300} onChange={e => setF({ ...f, tr: e.target.value })} placeholder="Translation" />
            <input className="input wide" value={f.example} maxLength={600} onChange={e => setF({ ...f, example: e.target.value })} placeholder="Your example sentence (optional)" />
            <button className="btn sm" type="submit" disabled={busy || !f.en.trim() || !f.tr.trim()}>{busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} Add</button>
            <button className="btn sm secondary" type="button" onClick={() => setBulk(bulk === null ? '' : null)}><ListPlus size={14} /> Add many</button>
          </form>
          {bulk !== null && (
            <div className="card md-bulk">
              <p>Paste or type one word per line — <b>word — translation — example</b>. The example is optional.</p>
              <textarea className="input" rows={6} value={bulk} onChange={e => setBulk(e.target.value)}
                placeholder={'hit it off — сразу поладить — We hit it off on the first day.\nlush greenery — пышная зелень'} />
              <div className="row-actions">
                <span className="md-bulk-count">{parseBulk(bulk).length} card(s) ready</span>
                <button className="btn sm" onClick={addBulk} disabled={busy}>Add cards</button>
              </div>
            </div>
          )}
          {msg && <div className="md-msg">{msg}</div>}
          {cards.length > 6 && (
            <div className="md-search"><Search size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search this deck" /></div>
          )}
          <div className="card md-list">
            {cards.length === 0 ? <div className="md-empty"><ListPlus size={18} /> No cards yet — add your first word above.</div>
              : shown.map(c => (
                <CardRow key={c.id} card={c}
                  onSaved={nc => setD(x => ({ ...x, cards: x.cards.map(k => (k.id === nc.id ? nc : k)) }))}
                  onDeleted={cid => setD(x => ({ ...x, cards: x.cards.filter(k => k.id !== cid) }))} />
              ))}
          </div>
        </>
      )}

      {tab === 'study' && cards.length > 0 && (
        <Flashcards cards={fcCards} trLabel="Translation"
          onRoundEnd={async ({ known: k, learning }) => { try { await api.saveDeckRound(id, k, learning); load(); } catch { /* ignore */ } }}
          extraActions={cards.length >= 2 && <button className="btn sm secondary" onClick={() => setTab('test')}><PenLine size={14} /> Take the test</button>} />
      )}
      {tab === 'test' && cards.length >= 2 && (
        <VocabQuiz cards={fcCards} trLabel="Translation" onFinish={(s, t) => api.vocabQuizResult(`deck:${id}`, s, t).catch(() => {})} />
      )}
    </div>
  );
}
