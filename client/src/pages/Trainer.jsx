import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, Headphones, PlayCircle, CheckCircle2, Lock, ArrowLeft, ArrowRight, Loader2, Microscope, FileText } from 'lucide-react';
import { api } from '../api/client';
import { renderInline } from '../utils/richtext';

// Explanation text: blank line = new block; "## " heading lines, "- " bullets,
// "1. " numbered lists; inline **bold**, *italic*, __underline__, [links](…).
export function renderExplanation(text) {
  const out = [];
  let list = null;
  const flush = () => { if (list) { out.push(list.ordered ? <ol key={out.length}>{list.items}</ol> : <ul key={out.length}>{list.items}</ul>); list = null; } };
  let para = [];
  const flushPara = () => { if (para.length) { out.push(<p key={out.length}>{para.flatMap((l, i) => i ? [<br key={`b${i}`} />, ...[].concat(renderInline(l, `p${out.length}-${i}`))] : [].concat(renderInline(l, `p${out.length}-${i}`)))}</p>); para = []; } };
  String(text || '').split('\n').forEach(raw => {
    const line = raw.trim();
    if (!line) { flushPara(); flush(); return; }
    const h = line.match(/^#{1,3}\s+(.*)$/);
    const ul = line.match(/^[-•*]\s+(.*)$/);
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    if (h) { flushPara(); flush(); out.push(<h2 key={out.length}>{renderInline(h[1], `h${out.length}`)}</h2>); return; }
    if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (list && list.ordered !== ordered) flush();
      if (!list) list = { ordered, items: [] };
      list.items.push(<li key={list.items.length}>{renderInline((ul || ol)[1], `l${out.length}-${list.items.length}`)}</li>);
      return;
    }
    flush();
    para.push(line);
  });
  flushPara(); flush();
  return out;
}

// Accepts youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, /live/ links.
export function youtubeId(url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

export function YouTubeEmbed({ url, title }) {
  const id = youtubeId(url);
  if (!id) return null;
  return (
    <div className="tr-video">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}?rel=0`}
        title={title || 'Video explanation'}
        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        loading="lazy"
      />
    </div>
  );
}

// ---------- Trainer home: Reading / Listening question types ----------
export default function Trainer() {
  const [params, setParams] = useSearchParams();
  const skill = params.get('skill') === 'listening' ? 'listening' : 'reading';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.trainerHome().then(setData).catch(e => setError(e.message)); }, []);

  const list = data?.[skill] || [];
  const open = list.filter(t => t.published);
  const tasks = open.reduce((a, t) => a + t.task_count, 0);
  const done = open.reduce((a, t) => a + t.done_count, 0);

  return (
    <div className="tr-page">
      <div className="section-head tr-hero">
        <div>
          <div className="section-head-title">Listening &amp; Reading Trainer</div>
          <div className="section-head-sub">Learn every IELTS question type one at a time: read or watch the explanation, then practise. No timer and no auto-submit — every task opens in the Analysis Studio so you can translate, link paraphrases and mark distractors.</div>
        </div>
        {tasks > 0 && (
          <div className="tr-overall">
            <strong>{done}<span>/{tasks}</span></strong>
            <small>{skill} tasks done</small>
          </div>
        )}
      </div>

      <div className="seg-tabs tr-tabs">
        <button className={`seg-tab${skill === 'reading' ? ' active' : ''}`} onClick={() => setParams({ skill: 'reading' }, { replace: true })}><BookOpen size={15} /> Reading</button>
        <button className={`seg-tab${skill === 'listening' ? ' active' : ''}`} onClick={() => setParams({ skill: 'listening' }, { replace: true })}><Headphones size={15} /> Listening</button>
      </div>

      {error && <div className="error-text">{error}</div>}
      {!data && !error && <div className="test-item-skeleton" style={{ height: 180 }} />}

      <div className="tr-grid">
        {list.map((t, i) => {
          const pct = t.task_count ? Math.round((t.done_count / t.task_count) * 100) : 0;
          const inner = (
            <>
              <div className="tr-card-top">
                <span className="tr-num">{i + 1}</span>
                {!t.published ? <span className="tr-soon"><Lock size={11} /> Soon</span>
                  : t.task_count && t.done_count === t.task_count ? <span className="tr-done"><CheckCircle2 size={12} /> Done</span> : null}
              </div>
              <h3>{t.qtype}</h3>
              <div className="tr-card-meta">
                <span className="icon-text"><FileText size={12} /> Explanation</span>
                {t.has_video && <span className="icon-text"><PlayCircle size={12} /> Video</span>}
                <span>{t.task_count} task{t.task_count === 1 ? '' : 's'}</span>
              </div>
              {t.published && t.task_count > 0 && (
                <div className="tr-bar"><span style={{ width: `${pct}%` }} /></div>
              )}
            </>
          );
          return t.published
            ? <Link key={t.id} to={`/trainer/${t.id}`} className="tr-card">{inner}</Link>
            : <div key={t.id} className="tr-card locked" aria-disabled="true">{inner}</div>;
        })}
      </div>
    </div>
  );
}

// ---------- One question type: explanation + video + tasks ----------
export function TrainerType() {
  const { typeId } = useParams();
  const navigate = useNavigate();
  const [t, setT] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setT(null); api.trainerType(typeId).then(setT).catch(e => setError(e.message)); }, [typeId]);

  if (error) return <div><div className="error-text">{error}</div><Link to="/trainer" className="btn secondary">Back to the Trainer</Link></div>;
  if (!t) return <div><div className="test-item-skeleton" style={{ height: 180 }} /></div>;

  const firstOpen = t.tasks.find(k => !k.completed_at) || t.tasks[0];
  return (
    <div className="tr-type">
      <Link to={`/trainer?skill=${t.skill}`} className="tr-back icon-text"><ArrowLeft size={15} /> {t.skill === 'listening' ? 'Listening' : 'Reading'} question types</Link>
      <div className="tr-type-head">
        <span className="tr-kicker">{t.skill === 'listening' ? <Headphones size={13} /> : <BookOpen size={13} />} {t.skill}</span>
        <h1>{t.qtype}</h1>
      </div>

      <div className="tr-type-layout">
        <article className="tr-explain card">
          <h2 className="tr-step"><span>1</span> Learn it</h2>
          {t.video_url && <YouTubeEmbed url={t.video_url} title={t.qtype} />}
          {t.explanation?.trim()
            ? <div className="tr-rich">{renderExplanation(t.explanation)}</div>
            : !t.video_url && <p className="tr-muted">The explanation for this question type is coming soon.</p>}
        </article>

        <aside className="tr-tasks card">
          <h2 className="tr-step"><span>2</span> Practise</h2>
          {!t.tasks.length && <p className="tr-muted">Tasks for this type are on their way.</p>}
          <ol className="tr-task-list">
            {t.tasks.map(k => (
              <li key={k.id}>
                <Link to={`/trainer/task/${k.id}`} className={`tr-task${k.completed_at ? ' done' : ''}`}>
                  <span className="tr-task-ic">{k.completed_at ? <CheckCircle2 size={16} /> : <Microscope size={16} />}</span>
                  <span className="tr-task-main">
                    <strong>{k.title}</strong>
                    <small>{k.completed_at ? `Best ${k.best_correct}/${k.total}` : 'Not started'}</small>
                  </span>
                  <ArrowRight size={15} />
                </Link>
              </li>
            ))}
          </ol>
          {firstOpen && <button className="btn tr-start" onClick={() => navigate(`/trainer/task/${firstOpen.id}`)}>{t.tasks.some(k => k.completed_at) ? 'Continue' : 'Start practising'} <ArrowRight size={15} /></button>}
        </aside>
      </div>
    </div>
  );
}
