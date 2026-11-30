import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen, Headphones, PenLine, Search, Clock, CheckCircle2, Play, BarChart3, FileText, PackageSearch,
  AudioLines, ArrowLeft, ArrowRight, RotateCcw, Eye, Hourglass, Puzzle
} from 'lucide-react';
import { api } from '../api/client';
import FilterDropdown from '../components/FilterDropdown';
import { formatBand } from '../utils/band';

const TYPES = [
  { key: 'reading', label: 'Reading', icon: BookOpen, color: 'var(--accent)', blurb: 'Full tests and single passages, marked instantly.' },
  { key: 'listening', label: 'Listening', icon: Headphones, color: 'var(--accent-2)', blurb: 'Full tests and single parts with the real recording.' },
  { key: 'dictation', label: 'Listening Dictation', icon: AudioLines, color: 'var(--ok)', blurb: 'Listen and fill in the missing words, as many times as you like.' },
  { key: 'writing', label: 'Writing', icon: PenLine, color: 'var(--warn)', blurb: 'Task 1 and Task 2, corrected by your teacher.' }
];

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
    ['reading', 'listening', 'writing'].forEach(k => {
      api.testsWithProgress(k).then(rows => {
        if (alive) setStats(s => ({ ...s, [k]: { total: rows.length, done: rows.filter(r => r.attempt_id).length } }));
      }).catch(() => {});
    });
    api.listDictations().then(rows => {
      if (alive) setStats(s => ({ ...s, dictation: { total: rows.length, done: rows.filter(r => r.attempt_count > 0).length } }));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Practice</div>
          <div className="section-head-sub">What would you like to practise today?</div>
        </div>
      </div>
      <div className="skill-choice-grid">
        {TYPES.map(t => {
          const st = stats[t.key];
          return (
            <button type="button" key={t.key} className="skill-choice" style={{ '--card-accent': t.color }} onClick={() => onChoose(t.key)}>
              <span className="skill-choice-icon"><t.icon size={22} strokeWidth={2} /></span>
              <span className="skill-choice-body">
                <span className="skill-choice-title">{t.label}</span>
                <span className="skill-choice-blurb">{t.blurb}</span>
                <span className="skill-choice-stats">
                  {st == null ? ' ' : st.total === 0 ? 'Nothing uploaded yet' : `${st.total} ${t.key === 'dictation' ? 'dictation' : 'test'}${st.total === 1 ? '' : 's'} · ${st.done} done`}
                </span>
              </span>
              <span className="skill-choice-arrow"><ArrowRight size={18} strokeWidth={2.2} /></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- Test card ----------------
function TestCard({ t, type, meta, onOpen }) {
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
      <button className={`tcard-btn${done ? ' secondary' : ''}`} onClick={() => onOpen(t)}>
        {done
          ? <><Eye size={14} strokeWidth={2.2} /> {pending ? 'View submission' : 'Review answers'}</>
          : <><Play size={13} strokeWidth={2.2} fill="currentColor" /> Start {badge || 'test'}</>}
      </button>
    </div>
  );
}

function DictationCard({ d, onOpen }) {
  const isNew = Date.now() - new Date(d.created_at).getTime() < WEEK_MS;
  const tried = d.attempt_count > 0;
  const num = testNumber(d.title);
  const meta = TYPES.find(t => t.key === 'dictation');
  return (
    <div className={`tcard${tried ? ' done' : ''}`} style={{ '--card-accent': meta.color }}>
      <div className="tcard-top">
        <span className="tcard-num" aria-hidden="true">{num || <AudioLines size={18} strokeWidth={2} />}</span>
        <span className="tcard-tags">
          {tried
            ? <span className="practice-card-tag done"><CheckCircle2 size={10} strokeWidth={2.6} /> {d.attempt_count}× tried</span>
            : isNew ? <span className="practice-card-tag new">New</span> : null}
        </span>
      </div>
      <div className="tcard-title" title={d.title}>{d.title}</div>
      <div className="tcard-meta">
        <span className="icon-text"><Puzzle size={12} strokeWidth={2.2} />{d.gap_count} gap{d.gap_count === 1 ? '' : 's'}</span>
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

// ---------------- Page ----------------
export default function Practice() {
  const [params, setParams] = useSearchParams();
  const skill = TYPES.some(t => t.key === params.get('skill')) ? params.get('skill') : null;
  const [scope, setScope] = useState('full');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [items, setItems] = useState(null); // null = loading
  const navigate = useNavigate();
  const meta = TYPES.find(t => t.key === skill);
  const scopeTabs = skill ? SCOPE_TABS[skill] : null;

  useEffect(() => {
    if (!skill) return;
    setItems(null);
    const load = skill === 'dictation' ? api.listDictations() : api.testsWithProgress(skill);
    load.then(setItems).catch(() => setItems([]));
  }, [skill]);

  function chooseType(k) {
    setParams(k ? { skill: k } : {});
    setScope('full');
    setSearch('');
  }

  const filtered = useMemo(() => {
    if (!items) return [];
    let rows = skill === 'dictation' ? items : items.filter(t => matchesScope(skill, t, scope));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(t => t.title.toLowerCase().includes(q));
    }
    return [...rows].sort((a, b) => sort === 'newest'
      ? new Date(b.created_at) - new Date(a.created_at)
      : new Date(a.created_at) - new Date(b.created_at));
  }, [items, skill, scope, search, sort]);

  if (!skill) return <SkillChooser onChoose={chooseType} />;

  function openTest(t) {
    if (t.attempt_id) navigate(`/practice/${skill}/${t.id}/review/${t.attempt_id}`);
    else navigate(`/practice/${skill}/${t.id}`);
  }

  const noun = skill === 'dictation' ? 'dictation' : 'test';

  return (
    <div>
      <button type="button" className="back-link" onClick={() => chooseType(null)}>
        <ArrowLeft size={14} strokeWidth={2.2} /> All skills
      </button>
      <div className="section-head">
        <div>
          <div className="section-head-title">{meta.label}</div>
          <div className="section-head-sub">{meta.blurb}</div>
        </div>
        <div className="seg-tabs" style={{ '--seg-accent': meta.color }}>
          {TYPES.map(t => (
            <button key={t.key} className={'seg-tab' + (skill === t.key ? ' active' : '')}
              style={skill === t.key ? { color: t.color } : undefined}
              onClick={() => chooseType(t.key)} title={t.label}>
              <t.icon size={15} strokeWidth={2} /><span className="seg-tab-label">{t.key === 'dictation' ? 'Dictation' : t.label}</span>
            </button>
          ))}
        </div>
      </div>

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
        {items !== null && (
          <span className="lesson-count-pill">{filtered.length} {noun}{filtered.length === 1 ? '' : 's'} found</span>
        )}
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

      {items !== null && filtered.length > 0 && (
        <div className="tcard-grid">
          {skill === 'dictation'
            ? filtered.map(d => <DictationCard key={d.id} d={d} onOpen={() => navigate(`/dictation/${d.id}`)} />)
            : filtered.map(t => <TestCard key={t.id} t={t} type={skill} meta={meta} onOpen={openTest} />)}
        </div>
      )}
    </div>
  );
}
