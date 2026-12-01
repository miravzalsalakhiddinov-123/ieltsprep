import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PenLine, ListOrdered, ListChecks, CheckSquare, ArrowUp, ArrowDown, Check, X, Send, RotateCcw, Loader2, Hourglass,
  CheckCircle2, MessageSquareText, Eye, ChevronDown, History, Cloud
} from 'lucide-react';
import { api } from '../../api/client';
import Blocks from './Blocks';
import CorrectedText, { AnnotationList } from '../CorrectedText';
import CriteriaScores from '../CriteriaScores';
import VoicePlayer from '../VoicePlayer';
import { WRITING_CRITERIA, fmtBand } from '../../utils/criteria';

const TYPE_META = {
  short: { label: 'Short answers', Icon: ListChecks },
  order: { label: 'Put in order', Icon: ListOrdered },
  choice: { label: 'Quiz', Icon: CheckSquare },
  writing: { label: 'Writing task', Icon: PenLine }
};

const countWords = s => (String(s || '').trim().match(/\S+/g) || []).length;
const fmtDate = d => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function emptyAnswers(ex) {
  if (ex.type === 'short') return { items: (ex.items || []).map(it => Array.from({ length: it.inputs || 1 }, () => '')) };
  if (ex.type === 'order') return { order: (ex.options || []).map((_, i) => i) };
  if (ex.type === 'choice') return { choices: (ex.questions || []).map(() => null) };
  return { text: '' };
}

function StatusBadge({ attempt, type }) {
  if (!attempt) return null;
  if (type === 'writing') {
    return attempt.review
      ? <span className="badge reviewed"><CheckCircle2 size={11} strokeWidth={2.4} /> Corrected · {fmtBand(attempt.review.overall_band)}</span>
      : <span className="badge pending"><Hourglass size={11} strokeWidth={2.4} /> Waiting for correction</span>;
  }
  if (attempt.status === 'marked') return <span className="badge reviewed"><CheckCircle2 size={11} strokeWidth={2.4} /> Marked{attempt.max_score ? ` · ${attempt.score}/${attempt.max_score}` : ''}</span>;
  if (attempt.status === 'reviewed') return <span className="badge reviewed"><CheckCircle2 size={11} strokeWidth={2.4} /> Checked by teacher{attempt.max_score ? ` · ${attempt.score}/${attempt.max_score}` : ''}</span>;
  return <span className="badge pending"><Hourglass size={11} strokeWidth={2.4} /> Waiting for your teacher</span>;
}

// ---------- corrected essay (inside the course) ----------
function CorrectedEssay({ writingAttemptId }) {
  const [data, setData] = useState(null);
  const [active, setActive] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.myWritingReview(writingAttemptId).then(setData).catch(e => setError(e.message)); }, [writingAttemptId]);
  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="test-item-skeleton" style={{ height: 120 }} />;
  const r = data.review;
  const task = data.texts.task1 != null ? 'task1' : 'task2';
  const text = data.texts[task] || '';
  if (!r) return <div className="ce-note"><Hourglass size={14} /> Your teacher hasn't corrected this version yet.</div>;
  const anns = r.tasks?.[task]?.annotations || [];
  return (
    <div className="ce-corrected">
      <CriteriaScores
        items={WRITING_CRITERIA.map(c => ({ short: c.short[task], label: c.label[task], value: r.tasks?.[task]?.criteria?.[c.key] }))}
        overall={r.overall_band} overallLabel="Band"
      />
      <div className="crit-legend">{WRITING_CRITERIA.map(c => <span key={c.key}><b>{c.short[task]}</b> {c.label[task]}</span>)}</div>
      {r.has_audio && <div style={{ marginTop: 12 }}><VoicePlayer src={`/api/writing/reviews/${data.attempt_id}/audio`} label="Voice feedback" /></div>}
      {r.general_comment && (
        <div className="ce-feedback"><MessageSquareText size={15} strokeWidth={2.2} /><div>{r.general_comment}</div></div>
      )}
      <div className="essay-layout" style={{ marginTop: 12 }}>
        <div className="ce-essay">
          <div className="ce-essay-head">Your essay — corrected</div>
          <CorrectedText text={text} annotations={anns} activeId={active} onPick={setActive} />
        </div>
        <div>
          <div className="ce-essay-head">Corrections & comments ({anns.length})</div>
          <AnnotationList text={text} annotations={anns} activeId={active} onPick={setActive} empty="No individual corrections." />
        </div>
      </div>
    </div>
  );
}

// ---------- main ----------
export default function CourseExercise({ ex, courseId, preview, highlight, onChanged }) {
  const meta = TYPE_META[ex.type] || TYPE_META.short;
  const draft = ex.attempts?.find(a => a.status === 'draft');
  const submitted = useMemo(() => (ex.attempts || []).filter(a => a.status !== 'draft').sort((a, b) => b.version - a.version), [ex.attempts]);
  const latest = submitted[0] || null;
  const [answers, setAnswers] = useState(() => (draft?.answers && Object.keys(draft.answers).length ? { ...emptyAnswers(ex), ...draft.answers } : emptyAnswers(ex)));
  const [editing, setEditing] = useState(() => !latest || !!draft);
  const [saveState, setSaveState] = useState(draft ? 'saved' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openVersion, setOpenVersion] = useState(() => (ex.type === 'writing' && !draft ? (submitted[0]?.id ?? null) : null));
  const [keyResult, setKeyResult] = useState(null);
  const timer = useRef(null);
  const ref = useRef(null);

  // Jump to this exercise when linked to it; re-align while images above it load.
  useEffect(() => {
    if (!highlight || !ref.current) return undefined;
    let userScrolled = false;
    const stop = () => { userScrolled = true; };
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchmove', stop, { passive: true });
    const go = () => { if (!userScrolled && ref.current) ref.current.scrollIntoView({ block: 'start' }); };
    go();
    const timers = [300, 900, 1800].map(ms => setTimeout(go, ms));
    return () => { timers.forEach(clearTimeout); window.removeEventListener('wheel', stop); window.removeEventListener('touchmove', stop); };
  }, [highlight]);

  // Writing: open the latest corrected version straight away when arriving from a message.
  useEffect(() => {
    if (ex.type === 'writing' && highlight && latest?.writing_attempt_id && latest.review) setOpenVersion(latest.id);
  }, [highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  function change(next) {
    setAnswers(next);
    if (preview) return;
    setSaveState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api.saveExerciseDraft(courseId, ex.id, next).then(() => setSaveState('saved')).catch(() => setSaveState('error'));
    }, 900);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  async function submit() {
    setError('');
    if (preview) { setError('Preview mode — staff answers aren’t saved.'); return; }
    if (ex.type === 'writing' && ex.min_words && countWords(answers.text) < ex.min_words) {
      if (!confirm(`Your answer has ${countWords(answers.text)} words; the task asks for at least ${ex.min_words}. Submit anyway?`)) return;
    }
    clearTimeout(timer.current);
    setBusy(true);
    try {
      const res = await api.submitExercise(courseId, ex.id, answers);
      setKeyResult(res);
      setEditing(false);
      setSaveState('');
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not submit.');
    } finally {
      setBusy(false);
    }
  }

  function tryAgain() {
    const fresh = ex.type === 'writing' && latest ? { text: latest.answers?.text || '' } : emptyAnswers(ex);
    setAnswers(fresh);
    setEditing(true);
    setKeyResult(null);
  }

  // Answers to show: what's being edited, or the latest submission when read-only.
  const shown = editing ? answers : (latest?.answers || answers);
  const result = editing ? null : latest?.result;
  const writingPending = ex.type === 'writing' && latest && !latest.review;
  const answerKey = ex.answer_key || keyResult?.answer_key;
  const shortKey = ex.answers || keyResult?.answers_key;

  return (
    <section className={`ce${highlight ? ' highlight' : ''}`} id={`ex-${ex.id}`} ref={ref}>
      <header className="ce-head">
        <span className="ce-icon"><meta.Icon size={17} strokeWidth={2.2} /></span>
        <div className="ce-head-main">
          <div className="ce-kind">{meta.label}{ex.type === 'writing' && ex.min_words ? ` · at least ${ex.min_words} words` : ''}</div>
          <h3 className="ce-title">{ex.title}</h3>
        </div>
        <StatusBadge attempt={latest} type={ex.type} />
      </header>

      {preview && <div className="ce-preview">Preview — answers aren't saved for staff accounts.</div>}
      {ex.intro?.length > 0 && <div className="ce-intro"><Blocks blocks={ex.intro} courseId={courseId} /></div>}

      {/* ---------- short answers ---------- */}
      {ex.type === 'short' && (
        <ol className="ce-items">
          {(ex.items || []).map((it, i) => (
            <li className="ce-item" key={i}>
              {it.prompt?.length > 0 && <div className="ce-item-prompt"><Blocks blocks={it.prompt} courseId={courseId} /></div>}
              <div className="ce-inputs">
                {Array.from({ length: it.inputs || 1 }, (_, j) => {
                  const val = shown.items?.[i]?.[j] ?? '';
                  const mark = result?.correct?.[i]?.[j];
                  const keys = shortKey?.[i]?.[j];
                  return (
                    <div className={`ce-input-row${mark === true ? ' ok' : mark === false ? ' bad' : ''}`} key={j}>
                      {(it.inputs || 1) > 1 && <span className="ce-input-num">{j + 1}</span>}
                      {(it.rows || 1) <= 1 ? (
                        <input className="input" value={val} disabled={!editing}
                          onChange={e => { const n = structuredClone(answers); n.items[i][j] = e.target.value; change(n); }} />
                      ) : (
                        <textarea className="input" rows={Math.min(8, it.rows)} value={val} disabled={!editing}
                          onChange={e => { const n = structuredClone(answers); n.items[i][j] = e.target.value; change(n); }} />
                      )}
                      {mark === true && <Check size={16} strokeWidth={2.8} className="ce-mark ok" />}
                      {mark === false && <X size={16} strokeWidth={2.8} className="ce-mark bad" />}
                      {!editing && mark === false && Array.isArray(keys) && keys.length > 0 && <div className="ce-key">Answer: {keys.join(' / ')}</div>}
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* ---------- order ---------- */}
      {ex.type === 'order' && (
        <ol className="ce-order">
          {(shown.order || []).map((optIdx, pos) => {
            const okPos = result?.positions?.[pos];
            return (
              <li key={optIdx} className={`ce-order-item${okPos === true ? ' ok' : okPos === false ? ' bad' : ''}`}>
                <span className="ce-order-num">{pos + 1}</span>
                <span className="ce-order-text">{ex.options[optIdx]}</span>
                {editing ? (
                  <span className="ce-order-move">
                    <button type="button" aria-label="Move up" disabled={pos === 0}
                      onClick={() => { const o = [...answers.order]; [o[pos - 1], o[pos]] = [o[pos], o[pos - 1]]; change({ order: o }); }}><ArrowUp size={14} strokeWidth={2.4} /></button>
                    <button type="button" aria-label="Move down" disabled={pos === answers.order.length - 1}
                      onClick={() => { const o = [...answers.order]; [o[pos + 1], o[pos]] = [o[pos], o[pos + 1]]; change({ order: o }); }}><ArrowDown size={14} strokeWidth={2.4} /></button>
                  </span>
                ) : okPos === true ? <Check size={16} strokeWidth={2.8} className="ce-mark ok" /> : okPos === false ? <X size={16} strokeWidth={2.8} className="ce-mark bad" /> : null}
              </li>
            );
          })}
        </ol>
      )}
      {ex.type === 'order' && !editing && answerKey && latest?.score !== latest?.max_score && (
        <div className="ce-solution">
          <div className="ce-solution-head">Correct order</div>
          <ol>{answerKey.map(i => <li key={i}>{ex.options[i]}</li>)}</ol>
        </div>
      )}

      {/* ---------- choice ---------- */}
      {ex.type === 'choice' && (
        <ol className="ce-items">
          {(ex.questions || []).map((q, i) => {
            const chosen = shown.choices?.[i];
            const correctIdx = (ex.choice_key || keyResult?.choice_key)?.[i];
            return (
              <li className="ce-item" key={i}>
                <div className="ce-item-prompt"><p className="cb-p">{q.prompt}</p></div>
                <div className="ce-choices">
                  {q.options.map((o, oi) => {
                    const cls = !editing && correctIdx != null ? (oi === correctIdx ? ' ok' : chosen === oi ? ' bad' : '') : '';
                    return (
                      <label key={oi} className={`ce-choice${chosen === oi ? ' on' : ''}${cls}`}>
                        <input type="radio" name={`q${ex.id}-${i}`} checked={chosen === oi} disabled={!editing}
                          onChange={() => { const n = structuredClone(answers); n.choices[i] = oi; change(n); }} />
                        {o}
                      </label>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* ---------- writing ---------- */}
      {ex.type === 'writing' && (
        <div className="ce-writing">
          {ex.prompt?.length > 0 && <div className="ce-writing-prompt"><Blocks blocks={ex.prompt} courseId={courseId} /></div>}
          {editing ? (
            <>
              <textarea className="input ce-essay-input" rows={14} value={answers.text || ''} placeholder="Write your report here…"
                onChange={e => change({ text: e.target.value })} spellCheck />
              <div className="ce-wc">
                <span className={ex.min_words && countWords(answers.text) < ex.min_words ? 'wc-low' : 'wc-ok'}>
                  {countWords(answers.text)} words{ex.min_words ? ` (min ${ex.min_words})` : ''}
                </span>
                <span className="ce-wc-hint">Your teacher corrects it in the Correction Studio.</span>
              </div>
            </>
          ) : null}
          {submitted.length > 0 && (
            <div className="ce-versions">
              <div className="ce-versions-head"><History size={14} strokeWidth={2.2} /> Your versions</div>
              {submitted.map(a => (
                <div key={a.id} className="ce-version">
                  <button type="button" className="ce-version-row" onClick={() => setOpenVersion(openVersion === a.id ? null : a.id)}>
                    <span className="ce-version-num">v{a.version}</span>
                    <span className="ce-version-date">{fmtDate(a.submitted_at)}</span>
                    {a.review ? <span className="ce-version-band">{fmtBand(a.review.overall_band)}</span> : <span className="badge pending">Waiting</span>}
                    <span className="ce-version-open">{a.review ? <><Eye size={13} /> Corrections</> : 'View'} <ChevronDown size={14} className={openVersion === a.id ? 'dropdown-chevron open' : 'dropdown-chevron'} /></span>
                  </button>
                  {openVersion === a.id && (
                    <div className="ce-version-body">
                      {a.review && a.writing_attempt_id ? <CorrectedEssay writingAttemptId={a.writing_attempt_id} /> : <div className="ce-submitted-text">{a.answers?.text}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* teacher feedback (non-writing) */}
      {!editing && latest?.feedback && ex.type !== 'writing' && (
        <div className="ce-feedback"><MessageSquareText size={15} strokeWidth={2.2} /><div><b>Teacher:</b> {latest.feedback}</div></div>
      )}
      {!editing && latest && latest.status === 'submitted' && ex.type !== 'writing' && (
        <div className="ce-note"><Hourglass size={14} /> Saved. Your teacher will check these answers{latest.max_score ? ` — ${latest.score}/${latest.max_score} marked automatically so far` : ''}.</div>
      )}

      {ex.after?.length > 0 && <div className="ce-intro"><Blocks blocks={ex.after} courseId={courseId} /></div>}

      {error && <div className="error-text" style={{ marginTop: 12 }}>{error}</div>}
      <footer className="ce-foot">
        {editing ? (
          <>
            <span className="ce-save">{saveState === 'saving' ? <><Loader2 size={12} className="spin" /> Saving…</> : saveState === 'saved' ? <><Cloud size={12} /> Draft saved</> : saveState === 'error' ? 'Not saved — check your connection' : ''}</span>
            {latest && <button className="btn secondary sm" onClick={() => setEditing(false)}>Cancel</button>}
            <button className="btn" onClick={submit} disabled={busy}>
              {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} strokeWidth={2.2} />} {ex.type === 'writing' ? (latest ? `Submit version ${latest.version + 1}` : 'Submit for correction') : 'Submit'}
            </button>
          </>
        ) : (
          <>
            <span className="ce-save">{latest ? `Submitted ${fmtDate(latest.submitted_at)}` : ''}</span>
            {ex.type === 'writing'
              ? <button className="btn secondary" onClick={tryAgain} disabled={writingPending} title={writingPending ? 'You can rewrite once your teacher has corrected this version' : undefined}><RotateCcw size={14} strokeWidth={2.2} /> Rewrite</button>
              : <button className="btn secondary" onClick={tryAgain}><RotateCcw size={14} strokeWidth={2.2} /> Try again</button>}
          </>
        )}
      </footer>
    </section>
  );
}
