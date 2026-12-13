import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X, ArrowRight, RotateCcw, Trophy, Volume2, Shuffle } from 'lucide-react';
import { speak, canSpeak } from './Flashcards';

const shuffle = a => { const b = [...a]; for (let k = b.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [b[k], b[j]] = [b[j], b[k]]; } return b; };
const norm = s => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[^\p{L}\p{N}' -]/gu, '').replace(/\s+/g, ' ').trim();
// the word (or phrase) blanked out of the student's own example, if it is in there
function gapOf(card) {
  if (!card.example) return null;
  const ex = card.example;
  const words = card.en.replace(/\(.*?\)/g, '').replace(/\b(sb|sth|someone|something|one's)\b/gi, ' ').split(/[\s/]+/).filter(w => w.length > 2);
  const whole = new RegExp(`\\b${card.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w*`, 'i');
  let m = ex.match(whole);
  if (!m && words.length) {
    const first = words[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, Math.max(3, words[0].length - 2));
    m = ex.match(new RegExp(`\\b${first}\\w*`, 'i'));
  }
  if (!m) return null;
  return { before: ex.slice(0, m.index), answer: m[0], after: ex.slice(m.index + m[0].length) };
}

function makeQuestions(cards, mode, count) {
  const pool = shuffle(cards).slice(0, count);
  const canMcq = cards.length >= 4;
  const choose = mode === 'choose' && canMcq;
  return pool.map((c, idx) => {
    let kinds;
    if (choose) kinds = ['mcq-tr', 'mcq-en', 'gap-mcq'];       // pick from options
    else if (mode === 'write' || !canMcq) kinds = ['type', 'gap']; // write the word
    else kinds = ['mcq-tr', 'type', 'mcq-en', 'gap'];             // mixed
    let kind = kinds[idx % kinds.length];
    const gap = gapOf(c);
    if ((kind === 'gap' || kind === 'gap-mcq') && !gap) kind = kind === 'gap' ? 'type' : 'mcq-en';
    const others = shuffle(cards.filter(o => o.id !== c.id && norm(o.en) !== norm(c.en)));
    if (kind === 'mcq-tr') return { kind, card: c, options: shuffle([c.tr, ...others.slice(0, 3).map(o => o.tr)]), answer: c.tr };
    if (kind === 'mcq-en') return { kind, card: c, options: shuffle([c.en, ...others.slice(0, 3).map(o => o.en)]), answer: c.en };
    if (kind === 'gap-mcq') return { kind, card: c, gap, options: shuffle([gap.answer, ...others.slice(0, 3).map(o => o.en)]), answer: gap.answer };
    if (kind === 'gap') return { kind, card: c, gap, answer: gap.answer, alt: c.en };
    return { kind: 'type', card: c, answer: c.en };
  });
}

// A short vocabulary test made from a set of cards (meaning, spelling, gap in your own example).
// onFinish(score, total) runs once when the last question is answered.
export default function VocabQuiz({ cards, trLabel = 'Translation', onFinish }) {
  const [mode, setMode] = useState(cards.length >= 4 ? 'choose' : 'write');
  const [count, setCount] = useState(() => Math.min(10, cards.length));
  const [qs, setQs] = useState(null);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [typed, setTyped] = useState('');
  const [results, setResults] = useState([]);
  const [finished, setFinished] = useState(false);
  const inputRef = useRef(null);

  const counts = useMemo(() => [5, 10, 20, 30].filter(n => n < cards.length).concat(cards.length), [cards.length]);
  const start = () => { setQs(makeQuestions(cards, mode, count)); setI(0); setPicked(null); setTyped(''); setResults([]); setFinished(false); };

  const q = qs?.[i];
  const done = qs && finished;
  useEffect(() => { if (q && (q.kind === 'type' || q.kind === 'gap') && picked === null) setTimeout(() => inputRef.current?.focus(), 30); }, [q, picked]);

  function answer(val) {
    if (picked !== null) return;
    const ok = q.kind === 'type' || q.kind === 'gap'
      ? [q.answer, q.alt].filter(Boolean).some(a => norm(a) === norm(val))
      : val === q.answer;
    setPicked(val);
    const next = [...results, { q, given: val, ok }];
    setResults(next);
    if (next.length === qs.length && onFinish) onFinish(next.filter(r => r.ok).length, next.length);
  }
  function nextQ() {
    if (i + 1 >= qs.length) { setFinished(true); return; }
    setI(i + 1); setPicked(null); setTyped('');
  }
  useEffect(() => {
    function onKey(e) {
      if (!q || picked === null || done) return;
      if (e.key === 'Enter') { e.preventDefault(); nextQ(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!qs) {
    return (
      <div className="vq-setup card">
        <h3>Test yourself</h3>
        <p>Questions are made from these {cards.length} words. Choose the right option, or write the word yourself — the gaps come from your own examples.</p>
        <div className="vq-opts">
          <div className="vq-opt-row"><span>Questions</span>
            <div className="seg-tabs small">
              {counts.map(n => <button key={n} className={`seg-tab${count === n ? ' active' : ''}`} onClick={() => setCount(n)}>{n === cards.length && n > 30 ? `All ${n}` : n}</button>)}
            </div>
          </div>
          <div className="vq-opt-row"><span>Answer by</span>
            <div className="seg-tabs small">
              {[['choose', 'Choose from options'], ['write', 'Write the word'], ['mixed', 'Mixed']].map(([k, l]) => (
                <button key={k} className={`seg-tab${mode === k ? ' active' : ''}`} onClick={() => setMode(k)} disabled={k !== 'write' && cards.length < 4}
                  title={k !== 'write' && cards.length < 4 ? 'Needs at least 4 words' : undefined}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        <button className="btn" onClick={start} disabled={!cards.length}>Start the test <ArrowRight size={15} /></button>
      </div>
    );
  }

  if (done) {
    const score = results.filter(r => r.ok).length;
    const wrong = results.filter(r => !r.ok);
    const pct = Math.round((score / results.length) * 100);
    return (
      <div className="vq-result card">
        <div className="vq-score">
          <Trophy size={20} />
          <b>{score}/{results.length}</b>
          <span>{pct >= 90 ? 'Excellent!' : pct >= 70 ? 'Good work!' : pct >= 50 ? 'Not bad — keep going.' : 'Keep practising — try the flashcards first.'}</span>
        </div>
        <div className="vq-bar"><span style={{ width: `${pct}%` }} /></div>
        {wrong.length > 0 && (
          <div className="vq-wrong">
            <h4>Words to review</h4>
            {wrong.map((r, k) => (
              <div key={k} className="vq-wrong-row">
                <b>{r.q.card.en}</b><span>{r.q.card.tr}</span>
                {r.given ? <small className="bad"><X size={12} /> {r.given}</small> : <small className="bad"><X size={12} /> no answer</small>}
              </div>
            ))}
          </div>
        )}
        <div className="row-actions" style={{ justifyContent: 'center' }}>
          <button className="btn sm" onClick={start}><RotateCcw size={14} /> New test</button>
          <button className="btn sm secondary" onClick={() => setQs(null)}><Shuffle size={14} /> Change settings</button>
        </div>
      </div>
    );
  }

  const isOk = picked !== null && results[results.length - 1]?.ok;
  return (
    <div className="vq card">
      <div className="vq-top">
        <span>Question {i + 1} of {qs.length}</span>
        <span className="vq-live"><Check size={12} /> {results.filter(r => r.ok).length}</span>
      </div>
      <div className="vq-bar"><span style={{ width: `${(results.length / qs.length) * 100}%` }} /></div>

      {q.kind === 'mcq-tr' && <div className="vq-prompt"><small>What does it mean?</small><b>{q.card.en}</b>{canSpeak && <button className="fk-say inline" onClick={() => speak(q.card.en)}><Volume2 size={14} /></button>}</div>}
      {q.kind === 'mcq-en' && <div className="vq-prompt"><small>Which word means</small><b>{q.card.tr}</b></div>}
      {q.kind === 'type' && <div className="vq-prompt"><small>Write the English word or phrase</small><b>{q.card.tr}</b></div>}
      {(q.kind === 'gap' || q.kind === 'gap-mcq') && (
        <div className="vq-prompt gap"><small>{q.kind === 'gap-mcq' ? 'Choose the word for the gap' : 'Write the missing word'} · <em>{q.card.tr}</em></small>
          <p>{q.gap.before}<span className="vq-blank">{picked !== null ? q.gap.answer : '_____'}</span>{q.gap.after}</p>
        </div>
      )}

      {(q.kind === 'mcq-tr' || q.kind === 'mcq-en' || q.kind === 'gap-mcq') && (
        <div className="vq-options">
          {q.options.map((o, k) => {
            const cls = picked === null ? '' : o === q.answer ? ' ok' : o === picked ? ' bad' : ' dim';
            return <button key={k} className={`vq-opt${cls}`} onClick={() => answer(o)} disabled={picked !== null}><span>{String.fromCharCode(65 + k)}</span>{o}</button>;
          })}
        </div>
      )}
      {(q.kind === 'type' || q.kind === 'gap') && (
        <form className="vq-type" onSubmit={e => { e.preventDefault(); if (picked === null) answer(typed); }}>
          <input ref={inputRef} className={`input${picked === null ? '' : isOk ? ' ok' : ' bad'}`} value={typed} disabled={picked !== null}
            onChange={e => setTyped(e.target.value)} placeholder="Type your answer…" autoComplete="off" autoCapitalize="off" spellCheck={false} />
          {picked === null && <button className="btn sm" type="submit">Check</button>}
        </form>
      )}

      {picked !== null && (
        <div className={`vq-feedback ${isOk ? 'ok' : 'bad'}`}>
          {isOk ? <><Check size={15} /> Correct!</> : <><X size={15} /> The answer is <b>{q.kind === 'mcq-tr' ? q.card.tr : q.answer}</b></>}
          <button className="btn sm" onClick={nextQ} autoFocus={!!q.options}>{i + 1 < qs.length ? <>Next <ArrowRight size={14} /></> : 'See result'}</button>
        </div>
      )}
    </div>
  );
}
