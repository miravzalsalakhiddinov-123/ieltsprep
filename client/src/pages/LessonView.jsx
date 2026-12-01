import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, PenLine, Mic, FileText, ListTree, Maximize2, X, Copy, Check, Award, AlignLeft, Clock } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { renderInline, renderRichText } from '../utils/richtext';

const SKILL_LABEL = { writing: 'Writing', speaking: 'Speaking' };
const TASK_LABEL = { task1: 'Task 1', task2: 'Task 2', part1: 'Part 1', part2: 'Part 2', part3: 'Part 3' };

const words = s => (String(s || '').replace(/[#*_]/g, ' ').match(/[A-Za-z0-9’'-]+/g) || []).length;
const paras = s => String(s || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

// Writing paragraphs get a quiet role label (Introduction, Overview, …) when the count fits the usual shape.
function paragraphRoles(n, task) {
  if (task === 'task1' && n === 4) return ['Introduction', 'Overview', 'Details 1', 'Details 2'];
  if (task === 'task1' && n === 3) return ['Introduction', 'Overview', 'Details'];
  if (task === 'task2' && n === 4) return ['Introduction', 'Body 1', 'Body 2', 'Conclusion'];
  if (task === 'task2' && n === 5) return ['Introduction', 'Body 1', 'Body 2', 'Body 3', 'Conclusion'];
  return null;
}

// Speaking answers written as "Q: … / A: …" (or "Examiner:" / "Candidate:") become a dialogue.
function dialogue(content) {
  const lines = String(content || '').split('\n').map(l => l.trim()).filter(Boolean);
  const rx = /^(q|a|question|answer|examiner|candidate|me|you|e|c)\s*[:\-–—]\s*/i;
  const tagged = lines.filter(l => rx.test(l));
  if (tagged.length < 2 || tagged.length < lines.length * 0.6) return null;
  const out = [];
  lines.forEach(l => {
    const m = l.match(rx);
    if (m) {
      const who = m[1].toLowerCase();
      out.push({ q: ['q', 'question', 'examiner', 'e', 'you'].includes(who), text: l.slice(m[0].length) });
    } else if (out.length) out[out.length - 1].text += ' ' + l;
    else out.push({ q: false, text: l });
  });
  return out;
}

// Prompt lines starting with "-", "•" or "*" (or after "You should say") show as bullets.
function PromptText({ text, cue }) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  let list = null;
  lines.forEach((raw, i) => {
    const l = raw.trim();
    if (!l) { list = null; return; }
    const bullet = l.match(/^[-•*–]\s*(.*)$/);
    if (bullet || (cue && list)) {
      if (!list) { list = []; blocks.push({ list }); }
      list.push(bullet ? bullet[1] : l);
      return;
    }
    list = null;
    blocks.push({ p: l, say: /you should say:?$/i.test(l), i });
    if (cue && /you should say:?$/i.test(l)) { list = []; blocks.push({ list }); }
  });
  return (
    <div className="sv-prompt-text">
      {blocks.map((b, i) => b.list
        ? (b.list.length ? <ul key={i}>{b.list.map((x, j) => <li key={j}>{renderInline(x, `l${i}${j}`)}</li>)}</ul> : null)
        : <p key={i} className={b.say ? 'say' : ''}>{renderInline(b.p, `p${i}`)}</p>)}
    </div>
  );
}

function Zoom({ src, onClose }) {
  useEffect(() => {
    const h = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="sv-zoom" onClick={onClose} role="dialog" aria-label="Task picture">
      <button className="sv-zoom-close" aria-label="Close"><X size={20} /></button>
      <img src={src} alt="Task visual" onClick={e => e.stopPropagation()} />
    </div>
  );
}

export default function LessonView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [lesson, setLesson] = useState(null);
  const [zoom, setZoom] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => { setLesson(null); api.getLesson(id).then(setLesson); }, [id]);

  const stats = useMemo(() => {
    if (!lesson) return null;
    const n = words(lesson.content);
    return { words: n, paras: paras(lesson.content).length, minutes: Math.max(1, Math.round(n / (lesson.skill === 'speaking' ? 140 : 200))) };
  }, [lesson]);

  if (!lesson) {
    return (
      <div className="sv-page">
        <div className="page-loading" aria-label="Loading sample">
          <div className="test-item-skeleton" style={{ width: 90, height: 34 }} />
          <div className="test-item-skeleton lg" />
          <div className="test-item-skeleton block" />
        </div>
      </div>
    );
  }

  // Mini-lessons (old Learn articles) keep a simple article layout.
  if (lesson.kind === 'mini_lesson') {
    return (
      <div className="lesson-view-page">
        <button type="button" className="back-link" onClick={() => navigate(-1)}><ArrowLeft size={14} strokeWidth={2.2} /> Back</button>
        <h1 className="lesson-view-title">{lesson.title}</h1>
        <div className="lesson-view-content">{renderRichText(lesson.content)}</div>
      </div>
    );
  }

  const isWriting = lesson.skill === 'writing';
  const imgSrc = lesson.has_image ? `/api/lessons/${lesson.id}/image` : null;
  const ps = paras(lesson.content);
  const roles = isWriting ? paragraphRoles(ps.length, lesson.task_type) : null;
  const talk = !isWriting ? dialogue(lesson.content) : null;
  const Icon = isWriting ? PenLine : Mic;
  const hasTask = !!(lesson.prompt || imgSrc || lesson.plan);

  async function copy() {
    try { await navigator.clipboard.writeText(lesson.content); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* ignore */ }
  }

  const answer = (
    <section className="sv-answer">
      <div className="sv-answer-head">
        <div className="sv-label"><Icon size={14} strokeWidth={2.4} /> {isWriting ? 'Model answer' : 'Sample answer'}</div>
        <button type="button" className="sv-copy" onClick={copy} title="Copy the answer">{copied ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}</button>
      </div>
      {talk ? (
        <div className="sv-dialogue">
          {talk.map((t, i) => (
            <div key={i} className={`sv-turn ${t.q ? 'q' : 'a'}`}>
              <span className="sv-turn-who">{t.q ? 'Examiner' : 'Candidate'}</span>
              <div className="sv-turn-text">{renderInline(t.text, `t${i}`)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="sv-answer-body">
          {ps.map((p, i) => (
            p.startsWith('#')
              ? <h3 key={i} className="sv-subhead">{renderInline(p.replace(/^#+\s*/, ''), `h${i}`)}</h3>
              : (
                <div key={i} className="sv-para">
                  {roles && <span className="sv-para-role">{roles[i]}</span>}
                  <p>{renderInline(p, `p${i}`)}</p>
                </div>
              )
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className={`sv-page${hasTask && isWriting ? '' : ' narrow'}`}>
      <button type="button" className="back-link" onClick={() => navigate(-1)}><ArrowLeft size={14} strokeWidth={2.2} /> Samples</button>

      <header className="sv-head">
        <span className={`sv-head-icon ${lesson.skill}`}><Icon size={22} strokeWidth={2} /></span>
        <div className="sv-head-main">
          <div className="sv-tags">
            <span className="sv-tag">{SKILL_LABEL[lesson.skill]} · {TASK_LABEL[lesson.task_type]}</span>
            {lesson.band_level && <span className="sv-tag band"><Award size={12} strokeWidth={2.4} /> {lesson.band_level}</span>}
          </div>
          <h1 className="sv-title">{lesson.title}</h1>
          <div className="sv-meta">
            <span><AlignLeft size={13} /> {stats.words} words</span>
            {isWriting && <span>{stats.paras} paragraph{stats.paras === 1 ? '' : 's'}</span>}
            <span><Clock size={13} /> ~{stats.minutes} min {isWriting ? 'read' : 'to say'}</span>
          </div>
        </div>
      </header>

      <div className={`sv-layout${hasTask && isWriting ? ' split' : ''}`}>
        {hasTask && (
          <aside className={`sv-task${!isWriting && lesson.task_type === 'part2' ? ' cue' : ''}`}>
            <div className="sv-label"><FileText size={14} strokeWidth={2.4} /> {isWriting ? 'The task' : lesson.task_type === 'part2' ? 'Cue card' : 'Questions'}</div>
            {lesson.prompt && <PromptText text={lesson.prompt} cue={!isWriting && lesson.task_type === 'part2'} />}
            {imgSrc && (
              <button type="button" className="sv-figure" onClick={() => setZoom(true)} aria-label="Enlarge the picture">
                <img src={imgSrc} alt="Task visual" loading="lazy" />
                <span className="sv-figure-zoom"><Maximize2 size={14} /> Enlarge</span>
              </button>
            )}
            {lesson.plan && (
              <div className="sv-plan">
                <div className="sv-label small"><ListTree size={13} strokeWidth={2.4} /> Plan</div>
                <PromptText text={lesson.plan} />
              </div>
            )}
          </aside>
        )}
        {answer}
      </div>

      {zoom && imgSrc && <Zoom src={imgSrc} onClose={() => setZoom(false)} />}
    </div>
  );
}
