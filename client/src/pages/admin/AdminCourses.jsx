import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Library, Plus, Layers, BookOpen, ListChecks, Users, Inbox, ClipboardCheck, Eye, Settings2, X } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

function NewCourse({ onClose, onCreated }) {
  const [f, setF] = useState({ title: '', subtitle: '', author: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { const c = await api.adminCreateCourse(f); onCreated(c); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal-panel" onClick={e => e.stopPropagation()} onSubmit={save} style={{ maxWidth: 520 }}>
        <div className="modal-panel-head" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>New course</h3>
          <button type="button" className="cadm-mini" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="field"><label>Title</label><input className="input" required value={f.title} onChange={e => setF({ ...f, title: e.target.value })} autoFocus /></div>
        <div className="field"><label>Subtitle</label><input className="input" value={f.subtitle} onChange={e => setF({ ...f, subtitle: e.target.value })} placeholder="e.g. IELTS Academic Writing" /></div>
        <div className="field"><label>Author</label><input className="input" value={f.author} onChange={e => setF({ ...f, author: e.target.value })} /></div>
        <div className="field"><label>Description</label><textarea className="input" rows={3} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
        <div className="field-hint" style={{ marginBottom: 12 }}>New courses start unpublished. Add modules and lessons, then publish when ready.</div>
        {error && <div className="error-text">{error}</div>}
        <div className="row-actions"><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Create course</button></div>
      </form>
    </div>
  );
}

export default function AdminCourses() {
  const { user } = useAuth();
  const isOwner = user?.role === 'admin';
  const navigate = useNavigate();
  const [courses, setCourses] = useState(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const load = () => api.adminCourses().then(setCourses).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Courses</div>
          <div className="section-head-sub">Build courses, decide who can study them, and follow every student's progress.</div>
        </div>
        {isOwner && <button className="btn" onClick={() => setCreating(true)}><Plus size={15} strokeWidth={2.4} /> New course</button>}
      </div>
      {error && <div className="error-text">{error}</div>}
      {!courses ? <div className="course-grid"><div className="test-item-skeleton" style={{ height: 240 }} /></div> : courses.length === 0 ? (
        <div className="card empty-state">
          <div className="empty-state-icon"><Library /></div>
          <div className="empty-state-title">No courses yet</div>
          <div className="empty-state-sub">Create the first course to get started.</div>
        </div>
      ) : (
        <div className="course-grid">
          {courses.map(c => (
            <div key={c.id} className="course-card clickable" onClick={() => navigate(`/admin/courses/${c.id}`)}>
              <div className="course-cover">
                <div className="course-cover-kicker">{c.subtitle || 'Course'}</div>
                <div className="course-cover-icon"><BookOpen size={20} strokeWidth={2.2} /></div>
              </div>
              <div>
                <div className="course-card-title">{c.title}</div>
                {c.author && <div className="course-card-sub">{c.author}</div>}
              </div>
              <div className="course-meta">
                <span><Layers size={13} /> {c.module_count} modules</span>
                <span><BookOpen size={13} /> {c.lesson_count} lessons</span>
                <span><ListChecks size={13} /> {c.exercise_count} exercises</span>
                <span><Users size={13} /> {c.student_count} students</span>
              </div>
              <div className="course-card-foot">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`badge ${c.published ? 'reviewed' : c.coming_soon ? 'accent' : 'neutral'}`}>{c.published ? 'Published' : c.coming_soon ? 'Coming soon' : 'Draft'}</span>
                  {c.pending_requests > 0 && <span className="badge pending"><Inbox size={11} strokeWidth={2.4} /> {c.pending_requests} request{c.pending_requests > 1 ? 's' : ''}</span>}
                  {c.awaiting_review > 0 && <span className="badge accent"><ClipboardCheck size={11} strokeWidth={2.4} /> {c.awaiting_review} to check</span>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn secondary sm" onClick={e => { e.stopPropagation(); navigate(`/admin/courses/preview/${c.slug}`); }}><Eye size={13} /> Preview</button>
                  <button className="btn sm" onClick={e => { e.stopPropagation(); navigate(`/admin/courses/${c.id}`); }}><Settings2 size={13} /> Manage</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <NewCourse onClose={() => setCreating(false)} onCreated={c => navigate(`/admin/courses/${c.id}`)} />}
    </div>
  );
}
