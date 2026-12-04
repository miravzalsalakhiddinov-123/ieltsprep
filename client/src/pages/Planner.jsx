import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2, Trophy, X, Flame, CalendarDays, Archive, ArchiveRestore, Pencil, ArrowRight, Check } from 'lucide-react';
import { api } from '../api/client';

export function ymd(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
function addDays(day, n) { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); }
function dayDiff(a, b) { return Math.round((new Date(`${a}T12:00:00`) - new Date(`${b}T12:00:00`)) / 86400000); }
function prettyDay(day, today) {
  const diff = dayDiff(day, today);
  const label = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  if (diff === 0) return { main: 'Today', sub: label };
  if (diff === -1) return { main: 'Yesterday', sub: label };
  if (diff === 1) return { main: 'Tomorrow', sub: label };
  return { main: label.split(',')[0], sub: label };
}

const PRESETS = [7, 10, 20, 30];

export default function Planner() {
  const today = ymd(new Date());
  return (
    <div className="pl-page">
      <div className="section-head">
        <div>
          <div className="section-head-title">Planner</div>
          <div className="section-head-sub">Plan each day and keep your streak going with 7, 10, 20 or 30-day challenges.</div>
        </div>
      </div>
      <div className="pl-layout">
        <DailyList today={today} />
        <Challenges today={today} />
      </div>
    </div>
  );
}

// ---------------- daily to-do ----------------
function DailyList({ today }) {
  const [day, setDay] = useState(today);
  const [tasks, setTasks] = useState(null);
  const [overdue, setOverdue] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const inputRef = useRef(null);

  const load = useCallback(() => {
    api.plannerTasks(day).then(r => { setTasks(r.tasks); setOverdue(day === today ? r.overdue : []); }).catch(e => setError(e.message));
  }, [day, today]);
  useEffect(() => { setTasks(null); load(); }, [load]);

  async function add(e) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setError('');
    try {
      const row = await api.plannerAddTask(day, t);
      setTasks(ts => [...(ts || []), row]);
      setText('');
      inputRef.current?.focus();
    } catch (err) { setError(err.message); }
  }
  async function patch(t, change) {
    setTasks(ts => ts.map(x => x.id === t.id ? { ...x, ...change } : x));
    try { await api.plannerUpdateTask(t.id, change); } catch (err) { setError(err.message); load(); }
  }
  async function remove(t) {
    setTasks(ts => ts.filter(x => x.id !== t.id));
    try { await api.plannerDeleteTask(t.id); } catch { load(); }
  }
  async function moveToday(t) {
    setOverdue(o => o.filter(x => x.id !== t.id));
    try { const row = await api.plannerUpdateTask(t.id, { day: today }); setTasks(ts => [...(ts || []), row]); } catch { load(); }
  }

  const label = prettyDay(day, today);
  const doneCount = (tasks || []).filter(t => t.done).length;

  return (
    <section className="card pl-daily">
      <div className="pl-day-nav">
        <button className="cadm-mini" onClick={() => setDay(d => addDays(d, -1))} aria-label="Previous day"><ChevronLeft size={16} /></button>
        <div className="pl-day-label">
          <strong>{label.main}</strong>
          <small>{label.sub}</small>
        </div>
        <button className="cadm-mini" onClick={() => setDay(d => addDays(d, 1))} aria-label="Next day"><ChevronRight size={16} /></button>
        {day !== today && <button className="pl-today-btn" onClick={() => setDay(today)}>Today</button>}
      </div>

      {tasks && tasks.length > 0 && (
        <div className="pl-daily-progress">
          <div className="pl-bar"><span style={{ width: `${Math.round((doneCount / tasks.length) * 100)}%` }} /></div>
          <span>{doneCount}/{tasks.length} done</span>
        </div>
      )}

      <form className="pl-add" onSubmit={add}>
        <input ref={inputRef} className="input" value={text} onChange={e => setText(e.target.value.slice(0, 300))} placeholder={day === today ? 'What will you do today? e.g. Cambridge 18 Reading Test 2' : 'Add a task for this day'} />
        <button className="btn" disabled={!text.trim()}><Plus size={16} /> Add</button>
      </form>
      {error && <div className="error-text">{error}</div>}

      {!tasks ? <div className="test-item-skeleton" style={{ height: 120 }} /> : (
        <ul className="pl-list">
          {tasks.length === 0 && <li className="pl-empty">Nothing planned for this day yet.</li>}
          {tasks.map(t => (
            <li key={t.id} className={`pl-item${t.done ? ' done' : ''}`}>
              <button className="pl-check" onClick={() => patch(t, { done: !t.done })} aria-label={t.done ? 'Mark as not done' : 'Mark as done'}>{t.done && <Check size={13} strokeWidth={3} />}</button>
              {editing === t.id ? (
                <input className="input pl-edit" autoFocus defaultValue={t.text}
                  onBlur={e => { const v = e.target.value.trim(); setEditing(null); if (v && v !== t.text) patch(t, { text: v }); }}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); }} />
              ) : (
                <span className="pl-text" onDoubleClick={() => setEditing(t.id)}>{t.text}</span>
              )}
              <span className="pl-item-actions">
                <button className="cadm-mini" onClick={() => setEditing(t.id)} aria-label="Edit"><Pencil size={12} /></button>
                {!t.done && <button className="cadm-mini" onClick={() => patch(t, { day: addDays(day, 1) }).then(load)} title="Move to the next day"><ArrowRight size={12} /></button>}
                <button className="cadm-mini danger" onClick={() => remove(t)} aria-label="Delete"><Trash2 size={12} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {overdue.length > 0 && (
        <div className="pl-overdue">
          <div className="pl-overdue-title">Unfinished from earlier days</div>
          {overdue.map(t => (
            <div key={t.id} className="pl-overdue-row">
              <span>{t.text}</span>
              <small>{prettyDay(t.day, today).main}</small>
              <button className="pl-today-btn" onClick={() => moveToday(t)}>Move to today</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------- challenges ----------------
function dayIndexOf(c, today) { return dayDiff(today, c.start_date); }

function Challenges({ today }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(() => { api.plannerChallenges().then(setData).catch(e => setError(e.message)); }, []);
  useEffect(load, [load]);

  async function startTemplate(t) {
    setError('');
    try { await api.plannerCreateChallenge({ template_id: t.id, start_date: today }); load(); } catch (e) { setError(e.message); }
  }

  const active = (data?.challenges || []).filter(c => !c.archived);
  const archived = (data?.challenges || []).filter(c => c.archived);
  const startedTemplates = new Set(active.map(c => c.template_id).filter(Boolean));
  const templates = (data?.templates || []).filter(t => !startedTemplates.has(t.id));

  return (
    <section className="pl-challenges">
      <div className="pl-ch-head">
        <h2 className="icon-text"><Trophy size={18} /> Challenges</h2>
        <button className="btn" onClick={() => setEditing({})}><Plus size={15} /> New challenge</button>
      </div>
      {error && <div className="error-text">{error}</div>}
      {!data && <div className="test-item-skeleton" style={{ height: 200 }} />}
      {data && !active.length && (
        <div className="card empty-state">
          <div className="empty-state-icon"><Flame size={22} /></div>
          <div className="empty-state-title">No challenge running</div>
          <div className="empty-state-sub">Start one below, or make your own — for example “10 days: 1 reading passage + 20 new words every day”.</div>
        </div>
      )}
      {active.map(c => <ChallengeCard key={c.id} c={c} today={today} onChange={load} onEdit={() => setEditing(c)} />)}

      {templates.length > 0 && (
        <div className="pl-templates">
          <div className="pl-sub-title">Ready-made challenges</div>
          <div className="pl-template-grid">
            {templates.map(t => (
              <div key={t.id} className="card compact pl-template">
                <div className="pl-template-days">{t.days}<small>days</small></div>
                <div className="pl-template-main">
                  <strong>{t.title}</strong>
                  {t.description && <p>{t.description}</p>}
                  <ul>{t.tasks.slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}{t.tasks.length > 4 && <li>+{t.tasks.length - 4} more</li>}</ul>
                </div>
                <button className="btn secondary sm" onClick={() => startTemplate(t)}>Start</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {archived.length > 0 && (
        <div className="pl-archived">
          <button className="pl-link" onClick={() => setShowArchived(s => !s)}><Archive size={13} /> {showArchived ? 'Hide' : 'Show'} archived ({archived.length})</button>
          {showArchived && archived.map(c => <ChallengeCard key={c.id} c={c} today={today} onChange={load} onEdit={() => setEditing(c)} />)}
        </div>
      )}

      {editing && <ChallengeEditor initial={editing} today={today} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </section>
  );
}

function ChallengeCard({ c, today, onChange, onEdit }) {
  const idx = dayIndexOf(c, today);
  const [view, setView] = useState(() => Math.max(0, Math.min(c.days - 1, idx)));
  const [checks, setChecks] = useState(c.checks || {});
  useEffect(() => { setChecks(c.checks || {}); }, [c]);

  const state = idx < 0 ? 'upcoming' : idx >= c.days ? 'finished' : 'running';
  const checked = Object.values(checks).reduce((a, v) => a + v.length, 0);
  const total = c.days * c.tasks.length;
  const pct = total ? Math.round((checked / total) * 100) : 0;
  const fullDays = Array.from({ length: c.days }, (_, d) => (checks[d] || []).length === c.tasks.length).filter(Boolean).length;
  let streak = 0;
  for (let d = Math.min(idx, c.days - 1); d >= 0; d--) {
    if ((checks[d] || []).length === c.tasks.length) streak++;
    else if (d === idx) continue; // today can still be finished
    else break;
  }

  async function toggle(day, ti) {
    if (day > idx) return;
    const on = (checks[day] || []).includes(ti);
    setChecks(cs => ({ ...cs, [day]: on ? (cs[day] || []).filter(x => x !== ti) : [...(cs[day] || []), ti] }));
    try { await api.plannerCheck(c.id, day, ti, !on); } catch { onChange(); }
  }
  async function archive() { await api.plannerUpdateChallenge(c.id, { archived: !c.archived }); onChange(); }
  async function remove() {
    if (!window.confirm(`Delete “${c.title}” and its progress?`)) return;
    await api.plannerDeleteChallenge(c.id); onChange();
  }

  const viewDate = addDays(c.start_date, view);
  const viewDone = checks[view] || [];
  return (
    <div className={`card pl-ch${c.archived ? ' archived' : ''}`}>
      <div className="pl-ch-top">
        <div>
          <div className="pl-ch-title">{c.title}</div>
          <div className="pl-ch-sub">
            {state === 'upcoming' && <>Starts {new Date(`${c.start_date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</>}
            {state === 'running' && <span>Day <b>{idx + 1}</b> of {c.days}</span>}
            {state === 'finished' && <>Finished · {fullDays}/{c.days} full days</>}
            {streak > 1 && state === 'running' && <span className="pl-streak"><Flame size={12} /> {streak}-day streak</span>}
          </div>
        </div>
        <div className="row-actions">
          <button className="cadm-mini" onClick={onEdit} aria-label="Edit"><Pencil size={13} /></button>
          <button className="cadm-mini" onClick={archive} title={c.archived ? 'Restore' : 'Archive'}>{c.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button>
          <button className="cadm-mini danger" onClick={remove} aria-label="Delete"><Trash2 size={13} /></button>
        </div>
      </div>
      {c.description && <p className="pl-ch-desc">{c.description}</p>}
      <div className="pl-daily-progress">
        <div className="pl-bar"><span style={{ width: `${pct}%` }} /></div>
        <span>{pct}%</span>
      </div>

      <div className="pl-grid" style={{ '--cols': Math.min(c.days, 10) }}>
        {Array.from({ length: c.days }, (_, d) => {
          const n = (checks[d] || []).length;
          const level = n === 0 ? 0 : n === c.tasks.length ? 3 : n / c.tasks.length >= 0.5 ? 2 : 1;
          return (
            <button key={d} className={`pl-cell l${level}${d === idx ? ' today' : ''}${d > idx ? ' future' : ''}${d === view ? ' sel' : ''}`}
              onClick={() => setView(d)} title={`Day ${d + 1} · ${addDays(c.start_date, d)} · ${n}/${c.tasks.length}`}>
              {d + 1}
            </button>
          );
        })}
      </div>

      <div className="pl-ch-day">
        <div className="pl-ch-day-head">
          <CalendarDays size={13} /> Day {view + 1} · {new Date(`${viewDate}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
          {view === idx && <span className="pl-now">today</span>}
        </div>
        {c.tasks.map((t, ti) => {
          const on = viewDone.includes(ti);
          return (
            <button key={ti} className={`pl-ch-task${on ? ' done' : ''}`} disabled={view > idx || c.archived} onClick={() => toggle(view, ti)}>
              <span className="pl-check">{on && <Check size={13} strokeWidth={3} />}</span>
              <span>{t}</span>
            </button>
          );
        })}
        {view > idx && <div className="pl-future-note">You can tick this day when it comes.</div>}
      </div>
    </div>
  );
}

export function ChallengeEditor({ initial, today, onClose, onSaved, template = false }) {
  const isNew = !initial.id;
  const [title, setTitle] = useState(initial.title || '');
  const [days, setDays] = useState(initial.days || 10);
  const [custom, setCustom] = useState(initial.days && !PRESETS.includes(initial.days));
  const [start, setStart] = useState(initial.start_date || today);
  const [tasks, setTasks] = useState((initial.tasks || []).join('\n'));
  const [description, setDescription] = useState(initial.description || '');
  const [published, setPublished] = useState(initial.published !== false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => tasks.split('\n').map(x => x.trim()).filter(Boolean), [tasks]);

  async function save(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    const body = { title, days: Number(days), tasks: list, description };
    try {
      if (template) {
        if (isNew) await api.adminCreateChallengeTemplate({ ...body, published });
        else await api.adminUpdateChallengeTemplate(initial.id, { ...body, published });
      } else if (isNew) await api.plannerCreateChallenge({ ...body, start_date: start });
      else await api.plannerUpdateChallenge(initial.id, { ...body, start_date: start });
      onSaved();
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-panel pl-editor" onClick={e => e.stopPropagation()} onSubmit={save} style={{ maxWidth: 560 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <strong>{isNew ? (template ? 'New challenge template' : 'New challenge') : 'Edit challenge'}</strong>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="field"><label>Name</label><input className="input" required value={title} onChange={e => setTitle(e.target.value)} placeholder="10-day reading sprint" maxLength={120} /></div>
        <div className="field">
          <label>Length</label>
          <div className="pl-presets">
            {PRESETS.map(p => (
              <button type="button" key={p} className={`pl-preset${!custom && Number(days) === p ? ' on' : ''}`} onClick={() => { setCustom(false); setDays(p); }}>
                {p === 7 ? '1 week' : `${p} days`}
              </button>
            ))}
            <button type="button" className={`pl-preset${custom ? ' on' : ''}`} onClick={() => setCustom(true)}>Custom</button>
            {custom && <input className="input pl-days-in" type="number" min={1} max={60} value={days} onChange={e => setDays(e.target.value)} />}
          </div>
        </div>
        {!template && <div className="field"><label>Start date</label><input className="input" type="date" value={start} onChange={e => setStart(e.target.value)} style={{ maxWidth: 200 }} /></div>}
        <div className="field">
          <label>Daily tasks — one per line</label>
          <textarea className="input" rows={5} value={tasks} onChange={e => setTasks(e.target.value)} placeholder={'1 reading passage (timed)\nLearn 20 new words\n15 minutes of listening'} />
          <div className="field-hint">{list.length} task{list.length === 1 ? '' : 's'} a day · up to 15</div>
        </div>
        <div className="field"><label>Description (optional)</label><input className="input" value={description} onChange={e => setDescription(e.target.value)} maxLength={600} /></div>
        {template && (
          <label className="pl-toggle"><input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} /> Show to students</label>
        )}
        {error && <div className="error-text">{error}</div>}
        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy || !title.trim() || !list.length}>{isNew ? (template ? 'Create template' : 'Start challenge') : 'Save'}</button>
        </div>
      </form>
    </div>
  );
}
