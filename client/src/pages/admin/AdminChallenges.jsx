import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Trophy } from 'lucide-react';
import { api } from '../../api/client';
import { ChallengeEditor, ymd } from '../Planner';

// Ready-made challenges students can start from their Planner with one click.
export default function AdminChallenges() {
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api.adminChallengeTemplates().then(setRows).catch(e => setError(e.message)); }, []);
  useEffect(load, [load]);

  async function toggle(t) { await api.adminUpdateChallengeTemplate(t.id, { published: !t.published }); load(); }
  async function remove(t) {
    if (!window.confirm(`Delete the template “${t.title}”? Challenges students already started stay.`)) return;
    await api.adminDeleteChallengeTemplate(t.id); load();
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Challenges</div>
          <div className="section-head-sub">Ready-made 7, 10, 20 or 30-day challenges. Students see them in their Planner and start them with one click; they can also make their own.</div>
        </div>
        <button className="btn" onClick={() => setEditing({})}><Plus size={15} strokeWidth={2.4} /> New template</button>
      </div>
      {error && <div className="error-text">{error}</div>}
      {!rows ? <div className="test-item-skeleton" style={{ height: 200 }} /> : rows.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-icon"><Trophy size={22} /></div>
          <div className="empty-state-title">No templates yet</div>
          <div className="empty-state-sub">Create one with “New template”, e.g. “30-day listening habit”.</div>
        </div>
      ) : (
        <div className="sp-admin-list">
          {rows.map(t => (
            <div key={t.id} className={`card compact sp-admin-item${t.published ? '' : ' hidden'}`}>
              <div className="sp-admin-main">
                <div className="sp-admin-title">{t.title} <span className="badge neutral" style={{ marginLeft: 6 }}>{t.days} days</span></div>
                <div className="card-sub" style={{ margin: '2px 0 6px' }}>{t.started} student{t.started === 1 ? '' : 's'} started · {t.tasks.length} daily task{t.tasks.length === 1 ? '' : 's'}</div>
                <div className="mr-admin-preview">{t.tasks.join(' · ')}</div>
              </div>
              <div className="row-actions" style={{ alignItems: 'flex-start' }}>
                <button className={`cadm-pill ${t.published ? 'on' : 'off'}`} onClick={() => toggle(t)}>{t.published ? 'Visible' : 'Hidden'}</button>
                <button className="cadm-mini" onClick={() => setEditing(t)} aria-label="Edit"><Pencil size={13} /></button>
                <button className="cadm-mini danger" onClick={() => remove(t)} aria-label="Delete"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <ChallengeEditor template initial={editing} today={ymd(new Date())} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}
