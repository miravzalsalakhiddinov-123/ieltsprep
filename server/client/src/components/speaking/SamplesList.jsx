import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, PenLine, Mic, PenSquare } from 'lucide-react';
import { api } from '../../api/client';

const TASK_LABEL = { task1: 'Task 1', task2: 'Task 2', part1: 'Part 1', part2: 'Part 2', part3: 'Part 3' };
const TASKS = { writing: ['task1', 'task2'], speaking: ['part1', 'part2', 'part3'] };

// Model answers your teacher added (Admin → Samples), for one skill.
export default function SamplesList({ skill }) {
  const [rows, setRows] = useState(null);
  const [task, setTask] = useState('all');
  const navigate = useNavigate();
  useEffect(() => { api.listLessons({ kind: 'sample', skill }).then(setRows).catch(() => setRows([])); }, [skill]);

  const shown = useMemo(() => (rows || []).filter(r => task === 'all' || r.task_type === task), [rows, task]);
  const Icon = skill === 'writing' ? PenLine : Mic;

  return (
    <div>
      <div className="type-tabs" style={{ marginBottom: 16 }}>
        {['all', ...TASKS[skill]].map(t => (
          <button type="button" key={t} className={'type-tab' + (task === t ? ' active' : '')} onClick={() => setTask(t)}>
            {t === 'all' ? 'All samples' : TASK_LABEL[t]}
            {rows && <span className="sp-count">{t === 'all' ? rows.length : rows.filter(r => r.task_type === t).length}</span>}
          </button>
        ))}
      </div>
      <div className="lesson-grid">
        {shown.map(l => (
          <div className="lesson-card" key={l.id} onClick={() => navigate(`/speaking-writing/samples/${l.id}`)} role="link" tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter') navigate(`/speaking-writing/samples/${l.id}`); }}>
            <div className="lesson-card-img">
              {l.has_image ? <img src={`/api/lessons/${l.id}/image`} alt="" /> : <div className="lesson-card-img-placeholder"><Icon /></div>}
              <span className="lesson-card-task">{TASK_LABEL[l.task_type]}</span>
            </div>
            <div className="lesson-card-body">
              <div className="lesson-card-title">{l.title}</div>
              {l.band_level && <span className="badge lesson-band-badge">{l.band_level}</span>}
              <button className="btn lesson-card-btn">Read sample <ArrowRight size={14} strokeWidth={2.2} /></button>
            </div>
          </div>
        ))}
        {rows === null && [0, 1, 2].map(i => <div className="practice-card-skeleton" key={i} style={{ height: 250 }} />)}
        {rows !== null && shown.length === 0 && (
          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <div className="empty-state">
              <div className="empty-state-icon"><PenSquare size={22} strokeWidth={2} /></div>
              <div className="empty-state-title">{rows.length === 0 ? 'No samples yet' : 'No samples for this task yet'}</div>
              <div className="empty-state-sub">Model answers from your teacher will appear here.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
