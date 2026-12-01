import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Save, Eye, Plus, Loader2 } from 'lucide-react';
import { api } from '../../../api/client';
import BlockEditor from './BlockEditor';
import ExerciseEditor from './ExerciseEditor';

export default function LessonEditor({ lessonId, course, modules, onBack, onSaved }) {
  const [lesson, setLesson] = useState(null);
  const [title, setTitle] = useState('');
  const [blocks, setBlocks] = useState([]);
  const [moduleId, setModuleId] = useState(null);
  const [published, setPublished] = useState(false);
  const [exercises, setExercises] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [newType, setNewType] = useState(null);

  useEffect(() => {
    api.adminGetLesson(lessonId).then(l => {
      setLesson(l); setTitle(l.title); setBlocks(l.blocks || []); setModuleId(l.module_id); setPublished(l.published); setExercises(l.exercises || []);
    }).catch(e => setError(e.message));
  }, [lessonId]);

  useEffect(() => {
    if (!dirty) return undefined;
    const h = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const touch = fn => (...a) => { setDirty(true); setMsg(''); fn(...a); };

  async function save() {
    setBusy(true); setError('');
    try {
      const l = await api.adminUpdateLesson(lessonId, { title, blocks, published, module_id: moduleId });
      setLesson(l); setDirty(false); setMsg('Saved');
      onSaved?.();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function deleteExercise(ref) {
    const ex = exercises.find(x => x.key === ref);
    if (!ex) { setBlocks(b => b.filter(x => !(x.type === 'exercise' && x.ref === ref))); setDirty(true); return; }
    if (!confirm(`Delete the exercise “${ex.title}”? Students' answers to it are deleted too.`)) return;
    await api.adminDeleteExercise(ex.id);
    setExercises(list => list.filter(x => x.id !== ex.id));
    setBlocks(b => b.filter(x => !(x.type === 'exercise' && x.ref === ref)));
    onSaved?.();
  }

  function back() {
    if (dirty && !confirm('Leave without saving your changes?')) return;
    onBack();
  }

  if (error && !lesson) return <div className="card"><div className="error-text">{error}</div></div>;
  if (!lesson) return <div className="test-item-skeleton" style={{ height: 400 }} />;

  return (
    <div>
      <div className="lesson-bar" style={{ top: 0 }}>
        <button className="lb-btn" onClick={back}><ChevronLeft size={15} /> Structure</button>
        <div className="crumbs">{course.title} · editing lesson</div>
        {msg && !dirty && <span className="badge reviewed">{msg}</span>}
        {dirty && <span className="badge pending">Unsaved changes</span>}
        <Link className="lb-btn" to={`/admin/courses/preview/${course.slug}/lessons/${lessonId}`} target="_blank"><Eye size={15} /> Preview</Link>
        <button className="btn sm" onClick={save} disabled={busy}>{busy ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save</button>
      </div>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="field"><label>Lesson title</label><input className="input" value={title} onChange={e => touch(setTitle)(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field" style={{ marginBottom: 0, flex: 1, minWidth: 220 }}><label>Module</label>
            <select value={moduleId || ''} onChange={e => touch(setModuleId)(Number(e.target.value))}>
              {modules.map(m => <option key={m.id} value={m.id}>{m.label ? `${m.label} — ` : ''}{m.title}</option>)}
            </select></div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, fontWeight: 600, paddingBottom: 9 }}>
            <input type="checkbox" checked={published} onChange={e => touch(setPublished)(e.target.checked)} /> Published (visible to students with access)
          </label>
        </div>
        {lesson.source_page && <div className="field-hint">From page {lesson.source_page} of the original book.</div>}
      </div>
      <div className="card">
        <h3>Content</h3>
        <BlockEditor
          blocks={blocks}
          onChange={touch(setBlocks)}
          courseId={course.id}
          exercises={exercises}
          onEditExercise={ex => setEditing(ex)}
          onDeleteExercise={deleteExercise}
        />
        <div className="block-add" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, alignSelf: 'center', marginRight: 4 }}>Add an exercise:</span>
          {[['short', 'Short answers'], ['order', 'Put in order'], ['choice', 'Quiz'], ['writing', 'Writing task']].map(([t, l]) => (
            <button key={t} type="button" className="btn secondary sm" onClick={() => setNewType(t)}><Plus size={11} /> {l}</button>
          ))}
        </div>
      </div>
      {editing && (
        <ExerciseEditor exercise={editing} courseId={course.id} onClose={() => setEditing(null)}
          onSaved={ex => { setExercises(list => list.map(x => (x.id === ex.id ? ex : x))); setEditing(null); onSaved?.(); }} />
      )}
      {newType && (
        <ExerciseEditor exercise={{ lessonId, type: newType }} courseId={course.id} onClose={() => setNewType(null)}
          onSaved={ex => {
            setExercises(list => [...list, ex]);
            setBlocks(b => [...b, { type: 'exercise', ref: ex.key }]);
            setNewType(null);
            onSaved?.();
          }} />
      )}
    </div>
  );
}
