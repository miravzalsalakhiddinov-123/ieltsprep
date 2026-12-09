import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, X, Gauge, ListChecks, Clock, Save, Flag, Loader2, ChevronDown, ChevronRight,
  TrendingDown, TrendingUp, Target, BookOpen, RotateCcw, Trophy, Trash2
} from 'lucide-react';
import { api } from '../api/client';
import { useLang, LangSwitch, Ring, pctColor, unitState } from './Grammar';

// Grammar diagnostic: ~190 questions covering every unit of the Grammar Bank.
// Answers save as the student goes (they can stop and come back); the server
// grades it and the results page shows strong and weak topics.
const TXT = {
  ru: {
    intro: 'Тест проверяет все темы Grammar Bank: времена, модальные глаголы, условные предложения, пассив, артикли, предлоги и другие. По результатам вы увидите, какие темы знаете хорошо, а какие нужно повторить.',
    tips: ['Не угадывайте — если не знаете, выберите вариант, который кажется верным, и идите дальше.', 'Ответы сохраняются автоматически — можно закончить позже.', 'Результат не влияет на оценки, он нужен, чтобы составить план повторения.']
  },
  uz: {
    intro: 'Test Grammar Bank ning barcha mavzularini tekshiradi: zamonlar, modal fe’llar, shart gaplar, majhul nisbat, artikllar, predloglar va boshqalar. Natijada qaysi mavzularni yaxshi bilishingiz va qaysilarini takrorlash kerakligini ko‘rasiz.',
    tips: ['Taxmin qilmang — bilmasangiz, to‘g‘riroq ko‘ringan javobni tanlab, davom eting.', 'Javoblar avtomatik saqlanadi — keyinroq tugatishingiz mumkin.', 'Natija baholarga ta’sir qilmaydi, u takrorlash rejasini tuzish uchun kerak.']
  }
};

export default function GrammarDiagnostic() {
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(null);         // { id, answers }
  const [answers, setAnswers] = useState({});
  const [sec, setSec] = useState(0);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [lang, setLang] = useLang(null);
  const pending = useRef({});
  const timer = useRef(null);
  const topRef = useRef(null);

  useEffect(() => {
    api.grammarDiag().then(r => {
      setD(r);
      if (r.open) {
        setAttempt(r.open); setAnswers(r.open.answers || {});
        const first = r.sections.findIndex(s => s.qids.some(q => !(r.open.answers || {})[q]));
        setSec(first < 0 ? r.sections.length - 1 : first);
      }
    }).catch(e => setError(e.message));
  }, []);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!attempt || !Object.keys(pending.current).length) return;
    const batch = pending.current; pending.current = {};
    setSaving(true);
    try { await api.grammarDiagSave(attempt.id, batch); }
    catch { pending.current = { ...batch, ...pending.current }; }
    setSaving(false);
  }, [attempt]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    // closing the tab: send the last unsaved answers
    const onLeave = () => {
      if (!attempt || !Object.keys(pending.current).length) return;
      try {
        fetch(`/api/grammar/diagnostic/${attempt.id}/answers`, { method: 'PUT', keepalive: true, credentials: 'include',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: pending.current }) });
      } catch { /* ignore */ }
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [attempt]);

  const qById = useMemo(() => new Map((d?.questions || []).map(q => [q.qid, q])), [d]);

  function pick(qid, opt) {
    setAnswers(a => ({ ...a, [qid]: opt }));
    pending.current[qid] = opt;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1200);
  }
  async function go(i) {
    await flush();
    setSec(i);
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function start() {
    try { const a = await api.grammarDiagStart(); setAttempt(a); setAnswers(a.answers || {}); setSec(0); }
    catch (e) { setError(e.message); }
  }
  async function finish() {
    setFinishing(true);
    try { await flush(); const r = await api.grammarDiagFinish(attempt.id); navigate(`/grammar/diagnostic/${r.id}`, { replace: true }); }
    catch (e) { setError(e.message); setFinishing(false); }
  }
  async function discard() {
    if (!window.confirm('Start again from the beginning? Your answers in this unfinished test will be deleted.')) return;
    await api.grammarDiagDiscard(attempt.id).catch(() => {});
    setAttempt(null); setAnswers({}); setSec(0);
  }

  if (error) return <div className="gr-page"><Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link><div className="error-text">{error}</div></div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 320 }} />;
  const tx = TXT[lang] || TXT.uz;

  if (!attempt) {
    const last = d.history[0];
    return (
      <div className="gr-page gd-intro-page">
        <div className="gr-unit-top">
          <Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link>
          <LangSwitch lang={lang} setLang={setLang} />
        </div>
        <div className="card gd-intro">
          <div className="gr-diag-ic big"><Gauge size={34} /></div>
          <h1>Grammar diagnostic test</h1>
          <p className="gd-lead">{tx.intro}</p>
          <div className="gd-facts">
            <div><ListChecks size={18} /><b>{d.total}</b><span>questions</span></div>
            <div><BookOpen size={18} /><b>{d.sections.length}</b><span>topics</span></div>
            <div><Clock size={18} /><b>40–50</b><span>minutes</span></div>
          </div>
          <ul className="gd-tips">{tx.tips.map((t, i) => <li key={i}><Check size={14} /> {t}</li>)}</ul>
          <button className="btn gd-start" onClick={start}>Start the test <ArrowRight size={16} /></button>
          {last && <p className="gd-last">Last result: <b>{last.score}/{last.total}</b> ({last.pct}%) · <Link to={`/grammar/diagnostic/${last.id}`}>see results</Link></p>}
        </div>
      </div>
    );
  }

  const answered = Object.keys(answers).length;
  const S = d.sections[sec];
  const secDone = s => s.qids.filter(q => answers[q]).length;
  const unanswered = d.total - answered;
  let n0 = 0; for (let i = 0; i < sec; i++) n0 += d.sections[i].qids.length;

  return (
    <div className="gd-run" ref={topRef}>
      <div className="gd-bar">
        <Link to="/grammar" className="tr-back icon-text" onClick={() => flush()}><ArrowLeft size={15} /> Save & exit</Link>
        <div className="gd-bar-mid">
          <span className="gd-bar-n"><b>{answered}</b> / {d.total} answered</span>
          <span className="gd-prog"><span style={{ width: `${(answered / d.total) * 100}%` }} /></span>
        </div>
        <span className="gd-saved">{saving ? <><Loader2 size={13} className="spin" /> Saving…</> : <><Save size={13} /> Saved</>}</span>
        <button className="btn sm" onClick={() => setConfirm(true)}><Flag size={14} /> Finish</button>
      </div>

      <div className="gd-layout">
        <aside className="gd-nav">
          {d.sections.map((s, i) => {
            const n = secDone(s), all = n === s.qids.length;
            return (
              <button key={s.key} className={`gd-nav-i${i === sec ? ' on' : ''}${all ? ' done' : ''}`} onClick={() => go(i)}>
                <span className="gd-nav-ic">{all ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
                <span className="gd-nav-t">{s.title.en}</span>
                <small>{n}/{s.qids.length}</small>
              </button>
            );
          })}
          <button className="gd-restart" onClick={discard}><Trash2 size={13} /> Start again</button>
        </aside>

        <div className="gd-main">
          <div className="gd-sec-head">
            <span className="gd-sec-k">Part {sec + 1} of {d.sections.length}</span>
            <h2>{S.title.en} <small>{S.title[lang]}</small></h2>
          </div>
          {S.qids.map((qid, k) => {
            const q = qById.get(qid);
            const a = answers[qid];
            return (
              <div key={qid} className={`gd-q${a ? ' answered' : ''}`}>
                <div className="gr-q-text"><span>{n0 + k + 1}</span> {q.q.split('___').map((part, i, arr) => (
                  <span key={i}>{part}{i < arr.length - 1 && <em className="gr-gap">{a || '_____'}</em>}</span>
                ))}</div>
                <div className="gr-opts">
                  {q.options.map(o => (
                    <button key={o} className={`gr-opt${a === o ? ' sel' : ''}`} onClick={() => pick(qid, o)}>{o}</button>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="gd-pager">
            <button className="btn secondary" disabled={sec === 0} onClick={() => go(sec - 1)}><ArrowLeft size={15} /> Previous</button>
            {sec < d.sections.length - 1
              ? <button className="btn" onClick={() => go(sec + 1)}>Next: {d.sections[sec + 1].title.en} <ArrowRight size={15} /></button>
              : <button className="btn" onClick={() => setConfirm(true)}><Flag size={15} /> Finish & see results</button>}
          </div>
        </div>
      </div>

      {confirm && (
        <div className="modal-overlay" onClick={() => !finishing && setConfirm(false)}>
          <div className="modal-panel trial-modal small" onClick={e => e.stopPropagation()}>
            <div className="trial-icon"><Flag size={22} /></div>
            <h3>Finish the test?</h3>
            <p>{unanswered > 0
              ? `You haven't answered ${unanswered} question${unanswered > 1 ? 's' : ''} — ${unanswered > 1 ? 'they' : 'it'} will count as wrong. You can also stop now and finish later.`
              : 'All questions are answered. Let’s see your results!'}</p>
            <div className="trial-actions">
              <button className="btn" onClick={finish} disabled={finishing}>{finishing ? <Loader2 size={15} className="spin" /> : <Check size={15} />} Finish and see results</button>
              <button className="btn secondary" onClick={() => setConfirm(false)} disabled={finishing}>Keep going</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Results ----------------
export function GrammarDiagnosticResult() {
  const { did } = useParams();
  const navigate = useNavigate();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);       // expanded category in the chart
  const [rev, setRev] = useState({});           // expanded review sections
  const [onlyWrong, setOnlyWrong] = useState(true);
  const [lang, setLang] = useLang(null);

  useEffect(() => { api.grammarDiagResult(did).then(setR).catch(e => setError(e.message)); }, [did]);
  if (error) return <div className="gr-page"><Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link><div className="error-text">{error}</div></div>;
  if (!r) return <div className="test-item-skeleton" style={{ height: 320 }} />;

  const list = r.unit_list;
  const unitById = new Map(list.map(u => [u.id, u]));
  const uScore = id => r.units?.[id];
  const cats = r.categories.filter(c => r.cats[c.key]).map(c => ({ ...c, ...r.cats[c.key], pct: Math.round((r.cats[c.key].c / r.cats[c.key].t) * 100) }));
  const sorted = [...cats].sort((a, b) => b.pct - a.pct);
  const strong = sorted.filter(c => c.pct >= 80);
  const toReview = list.filter(u => { const s = uScore(u.id); return s && s.c < s.t; });
  const coreOrder = ['present', 'perfect', 'future', 'modals', 'conditionals', 'passive'];
  const plan = [...toReview].sort((a, b) => {
    const sa = uScore(a.id), sb = uScore(b.id);
    const ca = coreOrder.includes(a.cat) ? 0 : 1, cb = coreOrder.includes(b.cat) ? 0 : 1;
    return (sa.c / sa.t) - (sb.c / sb.t) || ca - cb || a.id - b.id;
  }).slice(0, 6);
  const delta = r.previous ? r.score - r.previous.score : null;

  return (
    <div className="gr-page gd-res">
      <div className="gr-unit-top">
        <Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link>
        <LangSwitch lang={lang} setLang={setLang} />
      </div>

      <div className="card gd-res-hero">
        <Ring pct={r.pct} size={128} stroke={12} />
        <div className="gd-res-main">
          <div className="vb-kicker">Grammar diagnostic · {new Date(r.finished_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</div>
          <h1>{r.score} <small>/ {r.total} correct</small></h1>
          <div className="gd-res-chips">
            <span className="gr-level big">≈ {r.level} grammar</span>
            {delta !== null && <span className={`gd-delta ${delta >= 0 ? 'up' : 'down'}`}>{delta >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />} {delta >= 0 ? '+' : ''}{delta} since last test</span>}
            <span className="gd-chip"><Target size={13} /> {strong.length} strong topic{strong.length === 1 ? '' : 's'}</span>
            <span className="gd-chip"><TrendingDown size={13} /> {toReview.length} unit{toReview.length === 1 ? '' : 's'} to review</span>
          </div>
          <p className="gd-res-note">The level is only a rough guide from grammar questions — use the topics below to plan what to study.</p>
        </div>
        <div className="gd-res-actions">
          <button className="btn" onClick={() => navigate('/grammar?view=weak')}><BookOpen size={15} /> Study weak units</button>
          <button className="btn secondary" onClick={() => navigate('/grammar/diagnostic')}><RotateCcw size={15} /> Retake</button>
        </div>
      </div>

      <div className="gd-grid">
        <div className="card gd-chart">
          <h3>Results by topic</h3>
          <p className="card-sub">Tap a topic to see each unit.</p>
          {sorted.map(c => (
            <div key={c.key} className="gd-row-wrap">
              <button className={`gd-row${open === c.key ? ' open' : ''}`} onClick={() => setOpen(o => o === c.key ? null : c.key)}>
                <span className="gd-row-t">{open === c.key ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<span><b>{c.title.en}</b><small>{c.title[lang]}</small></span></span>
                <span className="gd-row-bar"><span style={{ width: `${c.pct}%`, background: pctColor(c.pct) }} /></span>
                <span className="gd-row-v" style={{ color: pctColor(c.pct) }}>{c.pct}%</span>
                <small className="gd-row-n">{c.c}/{c.t}</small>
              </button>
              {open === c.key && (
                <div className="gd-units">
                  {list.filter(u => u.cat === c.key && uScore(u.id)).map(u => {
                    const s = uScore(u.id); const st = unitState(s);
                    return (
                      <Link key={u.id} to={`/grammar/${u.id}`} className={`gd-unit ${st}`}>
                        <span className={`gd-dot ${st}`}>{st === 'strong' ? <Check size={11} strokeWidth={3} /> : <X size={11} strokeWidth={3} />}</span>
                        <span><b>{u.id}.</b> {u.en}</span>
                        <small>{s.c}/{s.t}</small>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="gd-side">
          <div className="card gd-plan">
            <h3><BookOpen size={17} /> Study these first</h3>
            {plan.length === 0 ? <p className="card-sub"><Trophy size={14} /> No mistakes — excellent work!</p> : (
              <ol>
                {plan.map(u => (
                  <li key={u.id}>
                    <Link to={`/grammar/${u.id}`}>
                      <span><b>Unit {u.id}</b> {u.en}<small>{u.title[lang]}</small></span>
                      <ArrowRight size={15} />
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="card gd-strong">
            <h3><Target size={17} /> Strong topics</h3>
            {strong.length === 0 ? <p className="card-sub">Topics where you score 80% or more will show here.</p>
              : <div className="gd-tags">{strong.map(c => <span key={c.key} className="gd-tag ok">{c.title.en} · {c.pct}%</span>)}</div>}
            <h3 style={{ marginTop: 16 }}><TrendingDown size={17} /> Needs work</h3>
            {sorted.filter(c => c.pct < 60).length === 0 ? <p className="card-sub">No topic below 60% — well done.</p>
              : <div className="gd-tags">{[...sorted].reverse().filter(c => c.pct < 60).map(c => <span key={c.key} className="gd-tag bad">{c.title.en} · {c.pct}%</span>)}</div>}
          </div>
        </div>
      </div>

      <div className="card gd-review">
        <div className="gd-review-head">
          <h3>Check your answers</h3>
          <label className="gd-only"><input type="checkbox" checked={onlyWrong} onChange={e => setOnlyWrong(e.target.checked)} /> Show only mistakes</label>
        </div>
        {r.categories.filter(c => r.cats[c.key]).map(c => {
          const items = r.review.filter(q => q.cat === c.key && (!onlyWrong || q.given !== q.answer));
          if (!items.length) return null;
          const isOpen = !!rev[c.key];
          return (
            <div key={c.key} className="gd-rsec">
              <button className="gd-rsec-h" onClick={() => setRev(x => ({ ...x, [c.key]: !isOpen }))}>
                {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {c.title.en} <small>{items.length}</small>
              </button>
              {isOpen && items.map(q => {
                const ok = q.given === q.answer;
                return (
                  <div key={q.qid} className={`gd-ritem ${ok ? 'ok' : 'bad'}`}>
                    <div className="gd-rq">{ok ? <Check size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />} {q.q.replace('___', '_____')}</div>
                    <div className="gd-ra">
                      {!ok && <span className="given">{q.given ? `Your answer: ${q.given}` : 'Not answered'}</span>}
                      <span className="right">Correct: {q.answer}</span>
                      <Link to={`/grammar/${q.unit}`}>Unit {q.unit}: {unitById.get(q.unit)?.en} <ArrowRight size={12} /></Link>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
