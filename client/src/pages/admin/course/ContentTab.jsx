import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, ArrowDown, Trash2, Plus, Pencil, Eye, ListChecks, Clock, Combine } from 'lucide-react';
import { api } from '../../../api/client';
import LessonEditor from './LessonEditor';

function InlineInput({ value, onSave, className, placeholder }) {
  const [v, setV] = useState(value || '');
  return (
    <input className={`input ${className || ''}`} value={v} placeholder={placeholder}
      onChange={e => setV(e.target.value)}
      onBlur={() => { if ((v || '') !== (value || '')) onSave(v); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  );
}

export default function ContentTab({ structure, reload, readOnly }) {
  const { course, modules } = structure;
  const [editingLesson, setEditingLesson] = useState(null);
  const [error, setError] = useState('');
  const run = fn => async (...a) => { setError(''); try { await fn(...a); await reload(); } catch (e) { setError(e.message); } };

  const moveModule = run(async (i, d) => {
    const ids = modules.map(m => m.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    await api.adminReorderModules(course.id, ids);
  });
  const moveLesson = run(async (m, i, d) => {
    const ids = m.lessons.map(l => l.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    await api.adminReorderLessons(m.id, ids);
  });
  const addModule = run(async () => {
    const title = prompt('Module title'); if (!title) return;
    await api.adminCreateModule(course.id, { title });
  });
  const addLesson = run(async m => {
    const title = prompt('Lesson title'); if (!title) return;
    const l = await api.adminCreateLesson(m.id, { title });
    setEditingLesson(l.id);
  });
  const mergeUp = run(async (m, i) => {
    const above = modules[i - 1];
    if (!confirm(`Merge “${m.title}” into “${above.title}”? Its ${m.lessons.length} lessons move to the end of “${above.title}” and this module is removed.`)) return;
    await api.adminMergeModule(m.id, above.id);
  });
  const deleteModule = run(async m => {
    if (!confirm(`Delete the module “${m.title}” with its ${m.lessons.length} lessons? This cannot be undone.`)) return;
    await api.adminDeleteModule(m.id);
  });
  const deleteLesson = run(async l => {
    if (!confirm(`Delete the lesson “${l.title}”? Its exercises and students' answers are deleted too.`)) return;
    await api.adminDeleteLesson(l.id);
  });

  if (editingLesson) {
    return <LessonEditor lessonId={editingLesson} course={course} modules={modules} onBack={() => { setEditingLesson(null); reload(); }} onSaved={reload} />;
  }

  return (
    <div>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
      {readOnly && <div className="field-hint" style={{ marginBottom: 10 }}>Only the owner admin can edit course content.</div>}
      {modules.map((m, i) => (
        <div key={m.id} className="cadm-module">
          <div className="cadm-module-head">
            {readOnly ? <b style={{ flex: 1 }}>{m.label ? `${m.label} — ` : ''}{m.title}</b> : (
              <>
                <InlineInput className="label-input" value={m.label} placeholder="Label" onSave={v => run(() => api.adminUpdateModule(m.id, { label: v || null }))()} />
                <InlineInput value={m.title} onSave={v => run(() => api.adminUpdateModule(m.id, { title: v }))()} />
                <button className={`cadm-pill ${m.published ? 'on' : 'off'}`} onClick={run(() => api.adminUpdateModule(m.id, { published: !m.published }))}>{m.published ? 'Published' : 'Hidden'}</button>
                <button className="cadm-mini" disabled={i === 0} onClick={() => moveModule(i, -1)} aria-label="Move module up"><ArrowUp size={13} /></button>
                <button className="cadm-mini" disabled={i === modules.length - 1} onClick={() => moveModule(i, 1)} aria-label="Move module down"><ArrowDown size={13} /></button>
                <button className="cadm-mini" disabled={i === 0} onClick={() => mergeUp(m, i)} title="Merge into the module above" aria-label="Merge into the module above"><Combine size={13} /></button>
                <button className="cadm-mini danger" onClick={() => deleteModule(m)} aria-label="Delete module"><Trash2 size={13} /></button>
              </>
            )}
          </div>
          {m.lessons.map((l, li) => (
            <div key={l.id} className="cadm-lesson">
              <span className="cadm-lesson-title" title={l.title}>{l.title}</span>
              <span className="cadm-lesson-meta">
                {l.exercises.length > 0 && <><ListChecks size={12} style={{ verticalAlign: -2 }} /> {l.exercises.length} · </>}
                <Clock size={12} style={{ verticalAlign: -2 }} /> {l.minutes}m
              </span>
              {readOnly ? (
                <span className={`cadm-pill ${l.published ? 'on' : 'off'}`} style={{ cursor: 'default' }}>{l.published ? 'Published' : 'Hidden'}</span>
              ) : (
                <>
                  <button className={`cadm-pill ${l.published ? 'on' : 'off'}`} onClick={run(() => api.adminUpdateLesson(l.id, { published: !l.published }))}>{l.published ? 'Published' : 'Hidden'}</button>
                  <button className="cadm-mini" disabled={li === 0} onClick={() => moveLesson(m, li, -1)} aria-label="Move up"><ArrowUp size={13} /></button>
                  <button className="cadm-mini" disabled={li === m.lessons.length - 1} onClick={() => moveLesson(m, li, 1)} aria-label="Move down"><ArrowDown size={13} /></button>
                </>
              )}
              <Link className="cadm-mini" to={`/admin/courses/preview/${course.slug}/lessons/${l.id}`} title="Preview as a student"><Eye size={13} /></Link>
              {!readOnly && <button className="cadm-mini" onClick={() => setEditingLesson(l.id)} title="Edit"><Pencil size={13} /></button>}
              {!readOnly && <button className="cadm-mini danger" onClick={() => deleteLesson(l)} aria-label="Delete lesson"><Trash2 size={13} /></button>}
            </div>
          ))}
          {!readOnly && (
            <div className="cadm-lesson"><button className="btn secondary sm" onClick={() => addLesson(m)}><Plus size={12} /> Lesson</button></div>
          )}
        </div>
      ))}
      {!readOnly && <button className="btn secondary" onClick={addModule}><Plus size={14} /> Add module</button>}
    </div>
  );
}
