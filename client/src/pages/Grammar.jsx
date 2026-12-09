import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  SpellCheck2, Search, Check, ArrowLeft, ArrowRight, Volume2, X, Lock, Sparkles, Lightbulb, ListChecks, AlertTriangle,
  Gauge, Target, TrendingDown, BookOpenCheck, Clock, Scale, Languages, GraduationCap, Eye, EyeOff
} from 'lucide-react';
import { api } from '../api/client';

// Grammar Bank: 145 units explained in Russian or Uzbek (the student picks),
// with English examples and common mistakes, plus a diagnostic test that shows
// which topics are strong and which need work.
const LANG_KEY = 'ielts_grammar_lang';
const LANGS = [['uz', 'O‘zbekcha'], ['ru', 'Русский']];
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
export function speak(text) {
  try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; u.rate = 0.92; window.speechSynthesis.speak(u); } catch { /* ignore */ }
}

export function useLang(hint) {
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem(LANG_KEY) || null; } catch { return null; } });
  // first visit: start in the language they chose for the vocabulary book, and remember it
  useEffect(() => {
    if (!lang && hint) { setLangState(hint); try { localStorage.setItem(LANG_KEY, hint); } catch { /* ignore */ } }
  }, [lang, hint]);
  const eff = lang || hint || 'uz';
  const setLang = l => { setLangState(l); try { localStorage.setItem(LANG_KEY, l); } catch { /* ignore */ } };
  return [eff, setLang];
}

export function LangSwitch({ lang, setLang }) {
  return (
    <div className="seg-tabs small gr-lang" role="group" aria-label="Explanation language">
      {LANGS.map(([k, label]) => (
        <button key={k} className={`seg-tab${lang === k ? ' active' : ''}`} onClick={() => setLang(k)}>{label}</button>
      ))}
    </div>
  );
}

// «English inside the explanation» is shown as an English example chip.
function RichRule({ text }) {
  const parts = String(text).split(/(«[^»]+»)/g);
  return (
    <>
      {parts.map((p, i) => p.startsWith('«') && p.endsWith('»')
        ? <q key={i} className="gr-en">{p.slice(1, -1)}</q>
        : <span key={i}>{p}</span>)}
    </>
  );
}

// strong / mixed / weak from the last diagnostic for one unit
export const unitState = r => !r ? null : r.c === r.t ? 'strong' : r.c === 0 ? 'weak' : 'mixed';
export const pctColor = p => p >= 75 ? 'var(--ok)' : p >= 50 ? 'var(--warn)' : 'var(--bad)';

export function Ring({ pct, size = 92, stroke = 9, label }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg className="gr-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-alt)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={pctColor(pct)} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="gr-ring-t">{label ?? `${pct}%`}</text>
    </svg>
  );
}

function DiagnosticCard({ d, lang }) {
  const navigate = useNavigate();
  const g = d.diagnostic;
  const cats = g?.cats ? d.categories.filter(c => g.cats[c.key]).map(c => ({ ...c, ...g.cats[c.key], pct: Math.round((g.cats[c.key].c / g.cats[c.key].t) * 100) })) : [];
  const weak = [...cats].sort((a, b) => a.pct - b.pct).filter(c => c.pct < 75).slice(0, 3);
  const strong = [...cats].sort((a, b) => b.pct - a.pct).filter(c => c.pct >= 75).slice(0, 3);
  if (!g || !g.finished_at) {
    return (
      <div className="card gr-diag-card intro">
        <div className="gr-diag-ic"><Gauge size={26} /></div>
        <div className="gr-diag-main">
          <h3>{g?.open ? 'Continue your diagnostic test' : 'Find your weak spots — grammar diagnostic'}</h3>
          <p>{lang === 'ru'
            ? 'Тест по всем темам. Покажет, какие темы вы знаете хорошо, а какие нужно повторить.'
            : 'Barcha mavzular bo‘yicha test. Qaysi mavzularni yaxshi bilishingizni va qaysilarini takrorlash kerakligini ko‘rsatadi.'}</p>
          <div className="gr-diag-meta"><span><ListChecks size={14} /> ~190 questions</span><span><Clock size={14} /> 40–50 min</span><span><Check size={14} /> Saved as you go</span></div>
        </div>
        <button className="btn" onClick={() => navigate('/grammar/diagnostic')}>
          {g?.open ? <>Continue ({g.open.answered} answered)</> : <>Start the test</>} <ArrowRight size={15} />
        </button>
      </div>
    );
  }
  return (
    <div className="card gr-diag-card done">
      <Ring pct={g.pct} />
      <div className="gr-diag-main">
        <div className="gr-diag-top">
          <h3>Diagnostic: {g.score}/{g.total}</h3>
          <span className="gr-level">≈ {g.level}</span>
        </div>
        <div className="gr-diag-cols">
          {weak.length > 0 && <div><small className="bad"><TrendingDown size={13} /> Needs work</small>{weak.map(c => <span key={c.key}>{c.title.en} <b style={{ color: pctColor(c.pct) }}>{c.pct}%</b></span>)}</div>}
          {strong.length > 0 && <div><small className="ok"><Target size={13} /> Strong</small>{strong.map(c => <span key={c.key}>{c.title.en} <b style={{ color: pctColor(c.pct) }}>{c.pct}%</b></span>)}</div>}
        </div>
      </div>
      <div className="gr-diag-actions">
        <button className="btn" onClick={() => navigate(`/grammar/diagnostic/${g.id}`)}>Full results <ArrowRight size={15} /></button>
        <button className="btn secondary sm" onClick={() => navigate('/grammar/diagnostic')}>{g.open ? `Continue retake (${g.open.answered})` : 'Retake test'}</button>
      </div>
    </div>
  );
}

export default function Grammar() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [params] = useSearchParams();
  const [cat, setCat] = useState(params.get('view') === 'weak' ? 'weak' : 'all');
  const [lang, setLang] = useLang(d?.lang_hint);
  const navigate = useNavigate();

  useEffect(() => { api.grammar().then(setD).catch(e => setError(e.message)); }, []);

  const diagUnits = d?.diagnostic?.units || null;
  const list = useMemo(() => {
    if (!d) return [];
    const s = q.trim().toLowerCase();
    return d.units.filter(u => (cat === 'all' || u.cat === cat || (cat === 'weak' && diagUnits && ['weak', 'mixed'].includes(unitState(diagUnits[u.id])))) && (!s
      || String(u.id) === s || u.en.toLowerCase().includes(s)
      || (u.title.ru || '').toLowerCase().includes(s) || (u.title.uz || '').toLowerCase().includes(s)));
  }, [d, q, cat, diagUnits]);

  if (error) return <div className="error-text">{error}</div>;
  if (!d) return <div className="test-item-skeleton" style={{ height: 320 }} />;

  const read = Object.keys(d.progress).length;
  const weakN = diagUnits ? d.units.filter(u => ['weak', 'mixed'].includes(unitState(diagUnits[u.id]))).length : 0;
  const resume = d.units.find(u => !d.progress[u.id]);
  const byCat = d.categories.map(c => ({ ...c, units: list.filter(u => u.cat === c.key) })).filter(c => c.units.length);

  return (
    <div className="gr-page">
      <div className="gr-hero">
        <div className="gr-hero-ic"><SpellCheck2 size={30} /></div>
        <div className="gr-hero-main">
          <div className="vb-kicker">Grammar Bank</div>
          <h1>English grammar, explained in {lang === 'ru' ? 'Russian' : 'Uzbek'}</h1>
          <p>{d.units.length} units from tenses to phrasal verbs — the rule, the form, examples and common mistakes.</p>
          <div className="gr-hero-stats">
            <span><b>{read}</b> / {d.units.length} units read</span>
            {diagUnits && <span><b>{weakN}</b> to review</span>}
          </div>
          <span className="vb-bar big"><span style={{ width: `${(read / d.units.length) * 100}%` }} /></span>
        </div>
        <div className="gr-hero-side">
          <LangSwitch lang={lang} setLang={setLang} />
          {resume && <button className="btn secondary" onClick={() => navigate(`/grammar/${resume.id}`)}>{read ? 'Next' : 'Start'}: Unit {resume.id} <ArrowRight size={15} /></button>}
        </div>
      </div>

      <DiagnosticCard d={d} lang={lang} />

      <div className="gr-tools">
        <div className="gr-search">
          <Search size={15} />
          <input className="input" placeholder={lang === 'ru' ? 'Поиск: present perfect, артикли, 42…' : 'Qidirish: present perfect, artikllar, 42…'} value={q} onChange={e => setQ(e.target.value)} />
          {q && <button className="cadm-mini" onClick={() => setQ('')} aria-label="Clear"><X size={13} /></button>}
        </div>
        <div className="gr-cats">
          <button className={`gr-cat${cat === 'all' ? ' on' : ''}`} onClick={() => setCat('all')}>All</button>
          {weakN > 0 && <button className={`gr-cat weak${cat === 'weak' ? ' on' : ''}`} onClick={() => setCat('weak')}><TrendingDown size={12} /> To review ({weakN})</button>}
          {d.categories.map(c => (
            <button key={c.key} className={`gr-cat${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)} title={c.title[lang]}>{c.title.en}</button>
          ))}
        </div>
      </div>

      {byCat.length === 0 && <div className="card empty-state"><div className="empty-state-title">Nothing found</div></div>}
      {byCat.map(c => {
        const cr = d.diagnostic?.cats?.[c.key];
        const cp = cr ? Math.round((cr.c / cr.t) * 100) : null;
        return (
          <section key={c.key} className="gr-sec">
            <div className="gr-sec-head">
              <h2>{c.title.en} <small>{c.title[lang]}</small></h2>
              {cp != null && <span className="gr-sec-pct" style={{ color: pctColor(cp) }}>Diagnostic {cp}%</span>}
            </div>
            <div className="gr-units">
              {c.units.map(u => {
                const st = diagUnits ? unitState(diagUnits[u.id]) : null;
                const isRead = !!d.progress[u.id];
                return (
                  <Link key={u.id} to={`/grammar/${u.id}`} className={`gr-unit${isRead ? ' read' : ''}${st ? ` ${st}` : ''}`}>
                    <span className="gr-unit-n">{isRead ? <Check size={14} strokeWidth={3} /> : u.id}</span>
                    <span className="gr-unit-t">
                      <b>{isRead && <em>{u.id}. </em>}{u.en}</b>
                      <small>{u.title[lang]}</small>
                    </span>
                    {st && <span className={`gr-tag ${st}`}>{st === 'strong' ? 'Strong' : st === 'weak' ? 'Review' : 'Partly'}</span>}
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const T = {
  ru: { form: 'Форма', rules: 'Правило', ex: 'Примеры', mist: 'Частые ошибки', cmp: 'Сравните', note: 'Для русскоговорящих', tip: 'Для IELTS', tr: 'Перевод', showTr: 'Показать перевод', hideTr: 'Скрыть перевод', diagWeak: 'В диагностическом тесте здесь были ошибки — прочитайте правило внимательно.', diagStrong: 'В диагностическом тесте вы ответили здесь правильно.' },
  uz: { form: 'Shakl', rules: 'Qoida', ex: 'Misollar', mist: 'Ko‘p uchraydigan xatolar', cmp: 'Solishtiring', note: 'O‘zbek tilida so‘zlashuvchilar uchun', tip: 'IELTS uchun', tr: 'Tarjima', showTr: 'Tarjimani ko‘rsatish', hideTr: 'Tarjimani yashirish', diagWeak: 'Diagnostik testda bu mavzuda xato qilgansiz — qoidani diqqat bilan o‘qing.', diagStrong: 'Diagnostik testda bu mavzuga to‘g‘ri javob bergansiz.' }
};

const BOX_IC = { cmp: Scale, note: Languages, tip: GraduationCap };

function FullUnit({ u, lang, t, showTr }) {
  return (
    <>
      {u.tables?.map((tb, k) => (
        <div key={k} className="gr-table-wrap">
          <table className="gr-table">
            <thead><tr>{tb.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{tb.rows.map((r, i) => <tr key={i}>{r.map((c, j) => j === 0 && tb.head[0] === '' ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ))}
      {u.sections.map((sec, i) => (
        <section key={i} className="card gr-sec-card">
          <h3><span className="gr-sec-n">{i + 1}</span>{sec.h[lang]}</h3>
          {sec.items.map((it, k) => {
            if (it.type === 'p') return <p key={k} className="gr-p"><RichRule text={it[lang]} /></p>;
            if (it.type === 'ex') return (
              <div key={k} className="gr-ex">
                <div className="gr-ex-en">
                  <span>{it.en}</span>
                  {canSpeak && <button className="vb-say" onClick={() => speak(it.en)} title="Listen"><Volume2 size={14} /></button>}
                </div>
                {showTr && <div className="gr-ex-tr">{it[lang]}</div>}
              </div>
            );
            const I = BOX_IC[it.type] || Lightbulb;
            return (
              <div key={k} className={`gr-box ${it.type}`}>
                <span className="gr-box-h"><I size={14} /> {t[it.type]}</span>
                <span><RichRule text={it[lang]} /></span>
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

export function GrammarUnit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [u, setU] = useState(null);
  const [error, setError] = useState(null);
  const [hint, setHint] = useState(null);
  const [lang, setLang] = useLang(hint);
  const [showTr, setShowTr] = useState(() => { try { return localStorage.getItem('ielts_grammar_tr') !== '0'; } catch { return true; } });
  const toggleTr = () => setShowTr(v => { try { localStorage.setItem('ielts_grammar_tr', v ? '0' : '1'); } catch { /* ignore */ } return !v; });

  useEffect(() => {
    setU(null); setError(null);
    api.grammarUnit(id).then(r => { setU(r); setHint(r.lang_hint || null); window.scrollTo(0, 0); }).catch(e => setError(e));
  }, [id]);
  const t = T[lang] || T.uz;

  if (error) {
    const trialish = error.code === 'trial_limit' || error.code === 'signup_required';
    return (
      <div className="gr-page">
        <Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link>
        <div className="card empty-state">
          <div className="empty-state-icon"><Lock size={22} /></div>
          <div className="empty-state-title">{trialish ? 'Unlock the whole Grammar Bank — free' : error.message}</div>
          {trialish && <div className="empty-state-sub">{error.message}</div>}
          {trialish && <button className="btn" style={{ marginTop: 12 }} onClick={() => navigate('/signup')}><Sparkles size={15} /> Create free account</button>}
        </div>
      </div>
    );
  }
  if (!u) return <div className="test-item-skeleton" style={{ height: 320 }} />;
  const st = unitState(u.diagnostic?.unit);

  return (
    <div className="gr-page gr-unit-page">
      <div className="gr-unit-top">
        <Link to="/grammar" className="tr-back icon-text"><ArrowLeft size={15} /> Grammar Bank</Link>
        <LangSwitch lang={lang} setLang={setLang} />
      </div>
      <div className="gr-unit-head">
        <span className="gr-unit-badge">Unit {u.id}</span>
        {u.category && <span className="gr-unit-cat">{u.category.en} · {u.category[lang]}</span>}
        <h1>{u.en}</h1>
        <p className="gr-unit-sub">{u.title[lang]}</p>
      </div>

      {st && (
        <div className={`gr-diag-note ${st}`}>
          {st === 'strong' ? <BookOpenCheck size={16} /> : <TrendingDown size={16} />}
          <span>{st === 'strong' ? t.diagStrong : t.diagWeak}</span>
        </div>
      )}

      {u.form && (
        <div className="gr-form">
          <span className="gr-label">{t.form}</span>
          <code>{u.form}</code>
        </div>
      )}

      {u.sections?.length ? (
        <>
          <div className="gr-tr-toggle">
            <button className="btn secondary sm" onClick={toggleTr}>{showTr ? <EyeOff size={14} /> : <Eye size={14} />} {showTr ? t.hideTr : t.showTr}</button>
          </div>
          <FullUnit u={u} lang={lang} t={t} showTr={showTr} />
          {u.mistakes.length > 0 && (
            <div className="card gr-block">
              <h3><AlertTriangle size={17} /> {t.mist}</h3>
              <ul className="gr-mistakes">
                {u.mistakes.map((m, i) => (
                  <li key={i}>
                    <span className="bad"><X size={13} strokeWidth={3} /> {m.wrong}</span>
                    <span className="good"><Check size={13} strokeWidth={3} /> {m.right}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <>
        <div className="card gr-block">
          <h3><Lightbulb size={17} /> {t.rules}</h3>
          <ol className="gr-rules">
            {u.rules.map((r, i) => <li key={i}><RichRule text={r[lang]} /></li>)}
          </ol>
        </div>

        <div className="gr-two">
          <div className="card gr-block">
            <h3><ListChecks size={17} /> {t.ex}</h3>
            <ul className="gr-examples">
              {u.examples.map((e, i) => (
                <li key={i}>
                  <span>{e}</span>
                  {canSpeak && <button className="vb-say" onClick={() => speak(e)} title="Listen"><Volume2 size={14} /></button>}
                </li>
              ))}
            </ul>
          </div>
          {u.mistakes.length > 0 && (
            <div className="card gr-block">
              <h3><AlertTriangle size={17} /> {t.mist}</h3>
              <ul className="gr-mistakes">
                {u.mistakes.map((m, i) => (
                  <li key={i}>
                    <span className="bad"><X size={13} strokeWidth={3} /> {m.wrong}</span>
                    <span className="good"><Check size={13} strokeWidth={3} /> {m.right}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        </>
      )}

      <div className="gr-pager">
        {u.prev ? <Link to={`/grammar/${u.prev.id}`} className="gr-pg"><small><ArrowLeft size={12} /> Unit {u.prev.id}</small><b>{u.prev.en}</b></Link> : <span />}
        {u.next ? <Link to={`/grammar/${u.next.id}`} className="gr-pg next"><small>Unit {u.next.id} <ArrowRight size={12} /></small><b>{u.next.en}</b></Link> : <span />}
      </div>
    </div>
  );
}
