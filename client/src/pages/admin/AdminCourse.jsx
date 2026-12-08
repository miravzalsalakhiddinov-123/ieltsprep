import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Eye, Layers, KeyRound, BarChart3, ClipboardCheck, Settings2, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import ContentTab from './course/ContentTab';
import AccessTab from './course/AccessTab';
import ProgressTab from './course/ProgressTab';
import SubmissionsTab from './course/SubmissionsTab';

function SettingsTab({ course, reload }) {
  const navigate = useNavigate();
  const [f, setF] = useState({ title: course.title, subtitle: course.subtitle || '', author: course.author || '', description: course.description || '', free_lessons: course.free_lessons ?? '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function save(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    try { await api.adminUpdateCourse(course.id, f); setMsg('Saved'); reload(); } catch (err) { setMsg(err.message); }
    finally { setBusy(false); }
  }
  async function remove() {
    const typed = prompt(`This deletes the course, all lessons, exercises, students' progress and answers. Type the course title to confirm:\n\n${course.title}`);
    if (typed !== course.title) return;
    await api.adminDeleteCourse(course.id);
    navigate('/admin/courses');
  }
  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)', maxWidth: 720 }}>
      <form className="card" onSubmit={save}>
        <h3>Course details</h3>
        <div className="field"><label>Title</label><input className="input" required value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></div>
        <div className="field"><label>Subtitle</label><input className="input" value={f.subtitle} onChange={e => setF({ ...f, subtitle: e.target.value })} /></div>
        <div className="field"><label>Author</label><input className="input" value={f.author} onChange={e => setF({ ...f, author: e.target.value })} /></div>
        <div className="field"><label>Description</label><textarea className="input" rows={4} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></div>
        <div className="field">
          <label>Free preview lessons</label>
          <input className="input" type="number" min={0} max={200} style={{ maxWidth: 140 }} placeholder="Default" value={f.free_lessons} onChange={e => setF({ ...f, free_lessons: e.target.value })} />
          <div className="field-hint">How many first lessons visitors and students without access can open for free. Leave empty to use the Free Trial default; 0 = fully locked.</div>
        </div>
        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          <span className="field-hint" style={{ margin: 0 }}>{msg}</span>
          <button className="btn" disabled={busy}>Save</button>
        </div>
      </form>
      <div className="card">
        <h3>Danger zone</h3>
        <p className="card-sub" style={{ margin: '0 0 12px' }}>Deleting a course removes every lesson, exercise and all student progress. Essays already in the Correction Studio stay there.</p>
        <button className="btn danger" onClick={remove}><Trash2 size={14} /> Delete course</button>
      </div>
    </div>
  );
}

export default function AdminCourse() {
  const { courseId } = useParams();
  const { user } = useAuth();
  const isOwner = user?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const [structure, setStructure] = useState(null);
  const [error, setError] = useState('');
  const tabs = [
    ['content', 'Content', Layers],
    ...(isOwner ? [['access', 'Access', KeyRound]] : []),
    ['progress', 'Progress', BarChart3],
    ['submissions', 'Submissions', ClipboardCheck],
    ...(isOwner ? [['settings', 'Settings', Settings2]] : [])
  ];
  const tab = tabs.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'content';

  const load = () => api.adminCourseStructure(courseId).then(setStructure).catch(e => setError(e.message));
  useEffect(() => { load(); }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="card"><div className="error-text">{error}</div></div>;
  if (!structure) return <div className="test-item-skeleton" style={{ height: 400 }} />;
  const c = structure.course;
  const lessonN = structure.modules.reduce((a, m) => a + m.lessons.length, 0);

  async function setStatus(st) {
    await api.adminUpdateCourse(c.id, { published: st === 'published', coming_soon: st === 'soon' });
    load();
  }
  const status = c.published ? 'published' : c.coming_soon ? 'soon' : 'draft';

  return (
    <div>
      <div className="course-hero">
        <div style={{ minWidth: 0 }}>
          <Link to="/admin/courses" className="course-back"><ChevronLeft size={14} /> All courses</Link>
          <h1 className="course-hero-title">{c.title}</h1>
          <div className="course-hero-sub">{[c.subtitle, c.author].filter(Boolean).join(' · ')} · {structure.modules.length} modules · {lessonN} lessons</div>
        </div>
        <div className="course-hero-actions">
          {isOwner ? (
            <div className="seg-tabs course-status" role="radiogroup" aria-label="Course status">
              {[['draft', 'Draft'], ['soon', 'Coming soon'], ['published', 'Published']].map(([k, l]) => (
                <button key={k} role="radio" aria-checked={status === k} className={'seg-tab' + (status === k ? ' active' : '')} onClick={() => status !== k && setStatus(k)}>{l}</button>
              ))}
            </div>
          ) : <span className={`badge ${c.published ? 'reviewed' : 'neutral'}`}>{c.published ? 'Published' : c.coming_soon ? 'Coming soon' : 'Draft'}</span>}
          <div className="field-hint" style={{ margin: 0, textAlign: 'right' }}>
            {status === 'draft' ? 'Hidden from students.' : status === 'soon' ? 'Students see it as “Coming soon” but can’t open it.' : 'Open to students with access.'}
          </div>
          <Link className="btn secondary sm" to={`/admin/courses/preview/${c.slug}`}><Eye size={13} /> Preview as student</Link>
        </div>
      </div>
      <div className="seg-tabs cadm-tabs">
        {tabs.map(([k, l, Icon]) => (
          <button key={k} className={`seg-tab${tab === k ? ' active' : ''}`} onClick={() => setParams({ tab: k })}><Icon size={14} strokeWidth={2.2} /> {l}</button>
        ))}
      </div>
      {tab === 'content' && <ContentTab structure={structure} reload={load} readOnly={!isOwner} />}
      {tab === 'access' && <AccessTab course={c} />}
      {tab === 'progress' && <ProgressTab course={c} />}
      {tab === 'submissions' && <SubmissionsTab course={c} />}
      {tab === 'settings' && <SettingsTab course={c} reload={load} />}
    </div>
  );
}
