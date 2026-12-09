import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen, Headphones, PenLine, Search, Clock, CheckCircle2, Play, BarChart3, FileText, PackageSearch,
  AudioLines, ArrowLeft, ArrowRight, RotateCcw, Eye, Hourglass, Puzzle, Brain, Microscope, Lock, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import FilterDropdown from '../components/FilterDropdown';
import SkillPicker from '../components/SkillPicker';
import { memoryStats } from './MemoryReading';
import { formatBand } from '../utils/band';
import { useTrial, areaLabel } from '../context/TrialContext';

const TYPES = [
  { key: 'listening', label: 'Listening', icon: Headphones, color: 'var(--accent-2)', blurb: 'Full tests and single parts with the real recording.' },
  { key: 'reading', label: 'Reading', icon: BookOpen, color: 'var(--accent)', blurb: 'Full tests and single passages, marked instantly.' },
  { key: 'dictation', label: 'Listening Dictation', icon: AudioLines, color: 'var(--ok)', blurb: 'Listen and fill in the missing words, as many times as you like.' },
  { key: 'writing', label: 'Writing', icon: PenLine, color: 'var(--warn)', blurb: 'Task 1 and Task 2, corrected by your teacher.' }
];

// Writing practice lives in Speaking & Writing; this page is Listening & Reading.
// Dictations are listed inside Listening, next to the tests.
const PAGE_TYPES = TYPES.filter(t => t.key === 'listening' || t.key === 'reading');
const SKILL_META = { listening: '30 mins • 40 questions', reading: '60 mins • 40 questions' };

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function NumberBadge({ n }) {
  return <span className="number-badge">{n}</span>;
}

// Sub-navigation under each skill: the whole test, or one section of it.
const SCOPE_TABS = {
  reading: [
    { key: 'full', label: 'Full Tests', icon: BookOpen },
    { key: 'part-1', label: 'Passage 1', icon: () => <NumberBadge n={1} /> },
    { key: 'part-2', label: 'Passage 2', icon: () => <NumberBadge n={2} /> },
    { key: 'part-3', label: 'Passage 3', icon: () => <NumberBadge n={3} /> }
  ],
  listening: [
    { key: 'full', label: 'Full Tests', icon: Headphones },
    { key: 'part-1', label: 'Part 1', icon: () => <NumberBadge n={1} /> },
    { key: 'part-2', label: 'Part 2', icon: () => <NumberBadge n={2} /> },
    { key: 'part-3', label: 'Part 3', icon: () => <NumberBadge n={3} /> },
    { key: 'part-4', label: 'Part 4', icon: () => <NumberBadge n={4} /> }
  ],
  writing: [
    { key: 'full', label: 'Full Test', icon: PenLine },
    { key: 'task1', label: 'Task 1 Only', icon: BarChart3 },
    { key: 'task2', label: 'Task 2 Only', icon: FileText }
  ]
};

function scopeBadge(type, t) {
  if (type === 'writing') {
    if (t.writing_tasks === 'task1') return 'Task 1';
    if (t.writing_tasks === 'task2') return 'Task 2';
    return null;
  }
  if (t.part_scope === 'part' && t.part_number) {
    return type === 'reading' ? `Passage ${t.part_number}` : `Part ${t.part_number}`;
  }
  return null;
}

function matchesScope(type, t, scopeKey) {
  if (scopeKey === 'full') {
    return type === 'writing' ? (t.writing_tasks || 'both') === 'both' : t.part_scope !== 'part';
  }
  if (type === 'writing') return t.writing_tasks === scopeKey;
  const n = parseInt(scopeKey.split('-')[1], 10);
  return t.part_scope === 'part' && t.part_number === n;
}

// "TEST 9", "Cambridge 18 — Test 2" → "9" / "2", shown big on the card.
function testNumber(title) {
  const m = String(title || '').match(/(\d+)\s*$/);
  return m ? m[1] : null;
}

// ---------------- Skill chooser (landing) ----------------
function SkillChooser({ onChoose }) {
  const [stats, setStats] = useState({});

  useEffect(() => {
    let alive = true;
    ['reading', 'listening'].forEach(k => {
      api.testsWithProgress(k).then(rows => {
        if (alive) setStats(s => ({ ...s, [k]: { total: rows.length, done: rows.filter(r => r.attempt_id).length } }));
      }).catch(() => {});
    });
    api.listDictations().then(rows => {
      if (alive) setStats(s => ({ ...s, dictation: { total: rows.length } }));
    }).catch(() => {});
    api.listMemoryTexts().then(rows => {
      if (alive) setStats(s => ({ ...s, memory: { total: rows.length } }));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const plural = (n, w) => (n == null ? null : `${n} ${w}${n === 1 ? '' : 's'}`);
  return (
    <SkillPicker
      kicker="Listening & Reading"
      items={PAGE_TYPES.map(t => {
        const st = stats[t.key];
        return {
          key: t.key, label: t.label, Icon: t.icon, color: t.color, meta: SKILL_META[t.key],
          pills: [
            st ? plural(st.total, 'test') : '…',
            t.key === 'listening' && stats.dictation?.total ? plural(stats.dictation.total, 'dictation') : null,
            t.key === 'reading' && stats.memory?.total ? plural(stats.memory.total, 'memory text') : null
          ],
          note: st && st.done ? `${st.done} done` : null,
          onClick: () => onChoose(t.key)
        };
      })}
    />
  );
}

// ---------------- Test card ----------------
function TestCard({ t, type, meta, onOpen, onRedo, onAnalyze, trialTag }) {
  const isNew = Date.now() - new Date(t.created_at).getTime() < WEEK_MS;
  const done = !!t.attempt_id;
  const pending = done && t.attempt_status === 'pending_review';
  const badge = scopeBadge(type, t);
  const num = testNumber(t.title);
  const scoreText = t.attempt_score_raw != null && t.attempt_score_total != null
    ? `${t.attempt_score_raw}/${t.attempt_score_total}` : null;
  const bandText = t.attempt_band != null ? `Band ${formatBand(t.attempt_band)}` : null;

  return (
    <div className={`tcard${done ? ' done' : ''}`} style={{ '--card-accent': meta.color }}>
      <div className="tcard-top">
        <span className="tcard-num" aria-hidden="true">{num || <meta.icon size={18} strokeWidth={2} />}</span>
        <span className="tcard-tags">
          {badge && <span className="practice-card-tag part">{badge}</span>}
          {type === 'reading' && t.reading_variant === 'general' && <span className="practice-card-tag part">GT</span>}
          {done
            ? (pending
              ? <span className="practice-card-tag pending"><Hourglass size={10} strokeWidth={2.6} /> In review</span>
              : <span className="practice-card-tag done"><CheckCircle2 size={10} strokeWidth={2.6} /> Done</span>)
            : isNew ? <span className="practice-card-tag new">New</span> : null}
          {trialTag === 'free' && <span className="practice-card-tag trial-free"><Sparkles size={10} strokeWidth={2.6} /> Free</span>}
          {trialTag === 'locked' && <span className="practice-card-tag trial-lock"><Lock size={10} strokeWidth={2.6} /> Sign up</span>}
        </span>
      </div>
      <div className="tcard-title" title={t.title}>{t.title}</div>
      <div className="tcard-meta">
        <span className="icon-text"><meta.icon size={12} strokeWidth={2.2} />{meta.label}</span>
        {t.duration_minutes && <span className="icon-text"><Clock size={12} strokeWidth={2.2} />{t.duration_minutes} min</span>}
      </div>
      {done && !pending && (scoreText || bandText) && (
        <div className="tcard-result">
          <span>Last result</span>
          <strong>{[scoreText, bandText].filter(Boolean).join(' · ')}</strong>
        </div>
      )}
      {pending && <div className="tcard-result muted"><span>Waiting for your teacher</span></div>}
      {done && !pending && onRedo ? (
        <div className="tcard-actions">
          <button className="tcard-btn secondary" onClick={() => onOpen(t)}><Eye size={14} strokeWidth={2.2} /> Review</button>
          <button className="tcard-btn redo" onClick={() => onRedo(t)} title="Practise again — not saved, doesn't change your results"><RotateCcw size={13} strokeWidth={2.4} /> Redo</button>
        </div>
      ) : (
        <button className={`tcard-btn${done ? ' secondary' : ''}`} onClick={() => onOpen(t)}>
          {done
            ? <><Eye size={14} strokeWidth={2.2} /> {pending ? 'View submission' : 'Review answers'}</>
            : <><Play size={13} strokeWidth={2.2} fill="currentColor" /> Start {badge || 'test'}</>}
        </button>
      )}
      {onAnalyze && !pending && (
        <button className="tcard-analyze" onClick={() => onAnalyze(t)} title="Open in Analysis Studio — no time limit, translate words, link paraphrases, mark distractors, download a PDF">
          <Microscope size={13} strokeWidth={2.2} /> Analyse
        </button>
      )}
    </div>
  );
}

function DictationCard({ d, onOpen }) {
  const isNew = Date.now() - new Date(d.created_at).getTime() < WEEK_MS;
  const tried = d.attempt_count > 0;
  const num = testNumber(d.title);
  const meta = TYPES.find(t => t.key === 'dictation');
  return (
    <div className={`tcard dict${tried ? ' done' : ''}`} style={{ '--card-accent': meta.color }}>
      <div className="tcard-top">
        <span className="tcard-num" aria-hidden="true"><AudioLines size={18} strokeWidth={2} /></span>
        <span className="tcard-tags">
          {tried
            ? <span className="practice-card-tag done"><CheckCircle2 size={10} strokeWidth={2.6} /> {d.attempt_count}× tried</span>
            : isNew ? <span className="practice-card-tag new">New</span> : null}
        </span>
      </div>
      <span className="tcard-kind"><AudioLines size={11} strokeWidth={2.4} /> Dictation{num ? ` ${num}` : ''}</span>
      <div className="tcard-title" title={d.title}>{d.title}</div>
      <div className="tcard-meta">
        <span className="icon-text"><Puzzle size={12} strokeWidth={2.2} />{d.gap_count} missing word{d.gap_count === 1 ? '' : 's'}</span>
      </div>
      {tried && (
        <div className="tcard-result">
          <span>Best</span>
          <strong>{d.best_score}/{d.gap_count}</strong>
        </div>
      )}
      <button className={`tcard-btn${tried ? ' secondary' : ''}`} onClick={() => onOpen(d)}>
        {tried ? <><RotateCcw size={14} strokeWidth={2.2} /> Try again</> : <><Play size={13} strokeWidth={2.2} fill="currentColor" /> Start dictation</>}
      </button>
    </div>
  );
}

// Memory reading text card (shown among the Reading tests).
function MemoryCard({ m, onOpen }) {
  const st = memoryStats(m.id);
  const fresh = Date.now() - new Date(m.created_at).getTime() < WEEK_MS;
  return (
    <div className={`tcard memo${st ? ' done' : ''}`} style={{ '--card-accent': 'var(--warn)' }}>
      <div className="tcard-top">
        <span className="tcard-num" aria-hidden="true"><Brain size={18} strokeWidth={2} /></span>
        <span className="tcard-tags">
          {m.level && <span className="practice-card-tag">{m.level}</span>}
          {fresh && !st && <span className="practice-card-tag new">New</span>}
        </span>
      </div>
      <span className="tcard-kind memo"><Brain size={11} strokeWidth={2.4} /> Memory reading</span>
      <div className="tcard-title" title={m.title}>{m.title}</div>
      <div className="tcard-meta">
        <span className="icon-text">{m.word_count} words</span>
        <span className="icon-text"><Clock size={12} strokeWidth={2.2} />~{Math.max(1, Math.round(m.word_count / 170))} min</span>
      </div>
      {st && <div className="tcard-result"><span>Best recall</span><strong>{st.best}% · {st.tries}×</strong></div>}
      <button className="tcard-btn" onClick={onOpen}><Play size={13} strokeWidth={2.2} fill="currentColor" /> {st ? 'Practise again' : 'Start'}</button>
    </div>
  );
}

// ---------------- Test list for one skill (also used inside Speaking & Writing) ----------------
export function TestList({ skill }) {
  const [scope, setScope] = useState('full');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [items, setItems] = useState(null); // null = loading
  const navigate = useNavigate();
  const meta = TYPES.find(t => t.key === skill);
  const scopeTabs = SCOPE_TABS[skill];
  const trial = useTrial();
  // Free trial: a guest can open a few items of each kind; the rest show a
  // lock and open the sign-up prompt instead of a dead-end error page.
  const guard = (area, ref, go) => () => {
    if (trial.canOpen(area, ref)) return go();
    trial.ask({ code: 'trial_limit', area, message: trial.isFirstOnly(area) ? 'Guests can try the first test (marked Free). Create a free account to open every test — it takes 30 seconds, and what you’ve done stays in your account.' : 'Create a free account to open all of them — it takes 30 seconds, and the tests you’ve done stay in your account.' });
  };
  const tagFor = (area, ref) => !trial.isGuest || !trial.status ? null
    : trial.hasUsed(area, ref) || (trial.isFirstOnly(area) && trial.canOpen(area, ref)) ? 'free'
    : trial.canOpen(area, ref) ? null : 'locked';

  const [dictations, setDictations] = useState([]);
  useEffect(() => {
    setItems(null); setScope('full'); setSearch(''); setDictations([]);
    const load = skill === 'dictation' ? api.listDictations() : api.testsWithProgress(skill);
    load.then(setItems).catch(() => setItems([]));
    if (skill === 'listening') api.listDictations().then(rows => setDictations(rows.map(d => ({ ...d, _dict: true })))).catch(() => {});
    if (skill === 'reading') api.listMemoryTexts().then(rows => setDictations(rows.map(d => ({ ...d, _memo: true })))).catch(() => {});
  }, [skill]);

  const filtered = useMemo(() => {
    if (!items) return [];
    let rows = skill === 'dictation' ? items : items.filter(t => matchesScope(skill, t, scope));
    // Listening: dictations sit among the full tests (newest first, like everything else).
    if ((skill === 'listening' || skill === 'reading') && scope === 'full') rows = [...rows, ...dictations];
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(t => t.title.toLowerCase().includes(q));
    }
    return [...rows].sort((a, b) => sort === 'newest'
      ? new Date(b.created_at) - new Date(a.created_at)
      : new Date(a.created_at) - new Date(b.created_at));
  }, [items, dictations, skill, scope, search, sort]);

  function openTest(t) {
    if (t.attempt_id) navigate(`/practice/${skill}/${t.id}/review/${t.attempt_id}`);
    else navigate(`/practice/${skill}/${t.id}`);
  }

  const noun = skill === 'dictation' ? 'dictation' : 'test';

  return (
    <>
      {scopeTabs && (
        <div className="type-tabs" style={{ marginBottom: 16 }}>
          {scopeTabs.map(s => (
            <button type="button" key={s.key} className={'type-tab' + (scope === s.key ? ' active' : '')} onClick={() => setScope(s.key)}>
              <span className="type-tab-icon"><s.icon size={15} strokeWidth={2} /></span>{s.label}
            </button>
          ))}
        </div>
      )}

      <div className="lesson-filters">
        <div className="search-box">
          <span className="search-box-icon"><Search size={14} strokeWidth={2} /></span>
          <input className="input search-box-input" placeholder={`Search ${noun}s…`} value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <FilterDropdown
          icon={<Clock size={14} strokeWidth={2} />}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'newest', label: 'Newest First' },
            { value: 'oldest', label: 'Oldest First' }
          ]}
        />
        {items !== null && (() => {
          const nd = filtered.filter(t => t._dict).length; const nm = filtered.filter(t => t._memo).length; const nt = filtered.length - nd - nm;
          return <span className="lesson-count-pill">{nt} {noun}{nt === 1 ? '' : 's'}{nd ? ` · ${nd} dictation${nd === 1 ? '' : 's'}` : ''}{nm ? ` · ${nm} memory text${nm === 1 ? '' : 's'}` : ''} found</span>;
        })()}
      </div>

      {items === null && (
        <div className="tcard-grid">
          {[0, 1, 2, 3].map(i => <div className="practice-card-skeleton" key={i} style={{ height: 178 }} />)}
        </div>
      )}

      {items !== null && filtered.length === 0 && (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><PackageSearch size={22} strokeWidth={2} /></div>
            <div className="empty-state-title">{items.length === 0 ? `No ${noun}s yet` : 'No matches'}</div>
            <div className="empty-state-sub">
              {items.length === 0
                ? `No ${meta.label.toLowerCase()} ${noun}s uploaded yet — ask your teacher.`
                : 'Nothing matches this filter — try a different section or search.'}
            </div>
          </div>
        </div>
      )}

      {trial.isGuest && trial.status && ['reading', 'listening', 'writing', 'dictation'].includes(skill) && (
        <div className="trial-hint">
          <Sparkles size={15} />
          <span>{trial.isFirstOnly(skill)
            ? <>As a guest you can try <b>the first {trial.limit(skill) === 1 ? areaLabel(skill, 1) : `${trial.limit(skill)} ${areaLabel(skill, 2)}`}</b> (marked <b>Free</b>). Sign up free to open all {items?.length || ''} of them.</>
            : trial.left(skill) > 0
            ? <><b>{trial.left(skill)} of {trial.limit(skill)}</b> free {areaLabel(skill, trial.limit(skill))} left to try{skill === 'writing' ? ' — sign up to have your teacher mark it' : ''}.</>
            : <>You’ve used your free {areaLabel(skill, trial.limit(skill))}. Sign up free to open all {items?.length || ''} of them.</>}</span>
          <button className="btn sm" onClick={() => navigate('/signup')}>Unlock all</button>
        </div>
      )}

      {items !== null && filtered.length > 0 && (
        <div className="tcard-grid">
          {filtered.map(t => t._memo
            ? <MemoryCard key={`m${t.id}`} m={t} onOpen={guard('memory', t.id, () => navigate(`/memory-reading/${t.id}`))} />
            : (skill === 'dictation' || t._dict)
            ? <DictationCard key={`d${t.id}`} d={t} onOpen={guard('dictation', t.id, () => navigate(`/dictation/${t.id}`))} />
            : <TestCard key={t.id} t={t} type={skill} meta={meta} trialTag={tagFor(skill, t.id)}
                onOpen={x => guard(skill, x.id, () => openTest(x))()}
                onRedo={skill === 'reading' || skill === 'listening' ? x => guard(skill, x.id, () => navigate(`/practice/${skill}/${x.id}?redo=1&from=${x.attempt_id}`))() : null}
                onAnalyze={skill === 'reading' || skill === 'listening' ? x => guard(skill, x.id, () => navigate(`/practice/${skill}/${x.id}/analyze${x.attempt_id ? `?from=${x.attempt_id}` : ''}`))() : null} />)}
        </div>
      )}
    </>
  );
}

// ---------------- Page ----------------
export default function Practice() {
  const [params, setParams] = useSearchParams();
  if (params.get('skill') === 'writing') return <Navigate to="/speaking-writing?tab=writing&view=practice" replace />;
  if (params.get('skill') === 'dictation') return <Navigate to="/practice?skill=listening" replace />;
  const skill = PAGE_TYPES.some(t => t.key === params.get('skill')) ? params.get('skill') : null;
  const meta = TYPES.find(t => t.key === skill);

  function chooseType(k) {
    setParams(k ? { skill: k } : {});
  }

  if (!skill) return <SkillChooser onChoose={chooseType} />;

  return (
    <div>
      <button type="button" className="back-link" onClick={() => chooseType(null)}>
        <ArrowLeft size={14} strokeWidth={2.2} /> Listening & Reading
      </button>
      <div className="section-head">
        <div>
          <div className="section-head-title">{meta.label}</div>
          <div className="section-head-sub">{meta.blurb}</div>
        </div>
        <div className="seg-tabs" style={{ '--seg-accent': meta.color }}>
          {PAGE_TYPES.map(t => (
            <button key={t.key} className={'seg-tab' + (skill === t.key ? ' active' : '')}
              style={skill === t.key ? { color: t.color } : undefined}
              onClick={() => chooseType(t.key)} title={t.label}>
              <t.icon size={15} strokeWidth={2} /><span className="seg-tab-label">{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      <TestList key={skill} skill={skill} />
    </div>
  );
}
