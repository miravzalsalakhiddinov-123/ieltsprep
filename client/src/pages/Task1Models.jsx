import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Search, Lock, LineChart, BarChart3, PieChart, Table2, Map, LayoutGrid, Eye, EyeOff, PenLine, X, ZoomIn } from 'lucide-react';
import { api } from '../api/client';

export const MODEL_TYPES = {
  line: { label: 'Line graph', Icon: LineChart },
  bar: { label: 'Bar chart', Icon: BarChart3 },
  pie: { label: 'Pie chart', Icon: PieChart },
  table: { label: 'Table', Icon: Table2 },
  map: { label: 'Map', Icon: Map },
  mixed: { label: 'Mixed charts', Icon: LayoutGrid }
};
const imgUrl = f => `/api/task1-models/img/${f}`;
const countWords = s => (String(s || '').trim().match(/\S+/g) || []).length;

// The library: filter by chart type, search, open a report.
export function Task1ModelList() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  useEffect(() => { api.task1Models().then(setList).catch(e => setError(e.message)); }, []);
  const counts = useMemo(() => (list || []).reduce((m, r) => ({ ...m, [r.type]: (m[r.type] || 0) + 1 }), {}), [list]);
  if (error) return <div className="error-text">{error}</div>;
  if (!list) return <div className="test-item-skeleton" style={{ height: 240 }} />;
  const shown = list.filter(r => (type === 'all' || r.type === type) && (!q.trim() || `${r.title} ${r.years}`.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div className="tm">
      <div className="tm-bar">
        <div className="tm-filters">
          <button className={type === 'all' ? 'on' : ''} onClick={() => setType('all')}>All <small>{list.length}</small></button>
          {Object.entries(MODEL_TYPES).filter(([k]) => counts[k]).map(([k, t]) => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}><t.Icon size={13} /> {t.label} <small>{counts[k]}</small></button>
          ))}
        </div>
        <label className="tm-search"><Search size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a topic…" /></label>
      </div>
      <div className="tm-grid">
        {shown.map(r => {
          const T = MODEL_TYPES[r.type] || MODEL_TYPES.bar;
          return (
            <button key={r.id} className={`tm-card${r.locked ? ' locked' : ''}`} onClick={() => navigate(r.locked ? '/signup' : `/writing/task1-models/${r.id}`)}>
              <span className="tm-thumb"><img src={imgUrl(r.img)} alt="" loading="lazy" />{r.locked && <span className="tm-lock"><Lock size={16} /></span>}</span>
              <span className="tm-meta"><T.Icon size={12} /> {T.label}{r.years ? ` · ${r.years}` : ''}</span>
              <span className="tm-title">{r.title}</span>
              <span className="tm-words">#{r.id} · {r.words} words</span>
            </button>
          );
        })}
        {!shown.length && <p className="tm-empty">No reports match.</p>}
      </div>
    </div>
  );
}

// /writing/task1-models/:id — one model report next to its chart.
export default function Task1ModelPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [practice, setPractice] = useState(false);
  const [draft, setDraft] = useState('');
  const [reveal, setReveal] = useState(true);
  const [zoom, setZoom] = useState(false);
  const top = useRef(null);
  useEffect(() => {
    setR(null); setError(''); setDraft(''); setZoom(false);
    setReveal(!practice);
    api.task1Model(id).then(setR).catch(e => setError(e.message));
    top.current?.scrollIntoView({ block: 'start' });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') setZoom(false); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const back = <Link to="/speaking-writing?tab=writing&view=models" className="tr-back icon-text"><ArrowLeft size={15} /> Task 1 model reports</Link>;
  if (error) return <div className="tm-page">{back}<div className="card empty-state"><div className="empty-state-icon"><Lock size={22} /></div><div className="empty-state-title">{error}</div></div></div>;
  if (!r) return <div className="test-item-skeleton" style={{ height: 320 }} />;
  const T = MODEL_TYPES[r.type] || MODEL_TYPES.bar;
  const togglePractice = () => { const p = !practice; setPractice(p); setReveal(!p); };

  return (
    <div className="tm-page" ref={top}>
      {back}
      <div className="tm-head">
        <div>
          <span className="tm-kicker"><T.Icon size={13} /> {T.label}{r.years ? ` · ${r.years}` : ''} · Report {r.index} of {r.total}</span>
          <h1>{r.title}</h1>
        </div>
        <div className="row-actions">
          <button className={`btn sm ${practice ? '' : 'secondary'}`} onClick={togglePractice}><PenLine size={14} /> {practice ? 'Practice mode on' : 'Write it yourself first'}</button>
        </div>
      </div>

      <div className="tm-split">
        <figure className="tm-chart" onClick={() => setZoom(true)} title="Click to enlarge">
          <img src={imgUrl(r.img)} alt={r.title} width={r.w} height={r.h} />
          <span className="tm-zoom"><ZoomIn size={14} /></span>
        </figure>

        <div className="tm-report">
          {practice && (
            <div className="tm-practice card">
              <div className="tm-practice-head"><PenLine size={14} /> Your report <small>{countWords(draft)} words · not saved</small></div>
              <textarea className="input" rows={9} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Introduction → Overview → Body 1 → Body 2. Aim for 150–200 words, then compare with the model." />
            </div>
          )}
          {!reveal ? (
            <button className="tm-reveal" onClick={() => setReveal(true)}><Eye size={16} /> Show the model report</button>
          ) : (
            <div className="tm-model card">
              <div className="tm-model-head">
                <span>Model report · {r.words} words</span>
                {practice && <button className="cadm-mini" onClick={() => setReveal(false)} title="Hide"><EyeOff size={13} /></button>}
              </div>
              {r.parts.map(([label, text], i) => (
                <div className={`tm-part p-${label.split(' ')[0].toLowerCase()}`} key={i}>
                  <span className="tm-part-label">{label}</span>
                  <p>{text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="tm-nav">
        {r.prev ? <button className="btn secondary sm" onClick={() => navigate(`/writing/task1-models/${r.prev}`)}><ArrowLeft size={14} /> Previous</button> : <span />}
        {r.next ? <button className="btn sm" onClick={() => navigate(`/writing/task1-models/${r.next}`)}>Next report <ArrowRight size={14} /></button> : <span />}
      </div>

      {zoom && (
        <div className="tm-lightbox" onClick={() => setZoom(false)}>
          <button className="tm-lightbox-x" aria-label="Close"><X size={18} /></button>
          <img src={imgUrl(r.img)} alt={r.title} />
        </div>
      )}
    </div>
  );
}
