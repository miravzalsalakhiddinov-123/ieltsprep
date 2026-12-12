// Helpers shared by the course import, the course API and the admin editor.

// Plain text of one content block (for search and reading-time estimates).
function blockText(b) {
  if (!b || typeof b !== 'object') return '';
  switch (b.type) {
    case 'p': case 'label': case 'h3': case 'h2': return b.text || '';
    case 'list': return (b.items || []).join(' ');
    case 'callout': return (b.paras || []).join(' ');
    case 'examples': return (b.items || []).map(i => i.text).join(' ');
    case 'table': return (b.rows || []).map(r => r.join(' ')).join(' ');
    case 'vocab': return [b.title, ...(b.items || []).map(i => [i.en, i.tr, i.ex].filter(Boolean).join(' '))].filter(Boolean).join(' ');
    case 'cuecard': return [b.topic, ...(b.points || [])].join(' ');
    case 'model': return [b.title, ...(b.parts || []).map(p => `${p.label || ''} ${p.text || ''}`)].filter(Boolean).join(' ');
    default: return '';
  }
}

const stripMd = s => String(s || '').replace(/\*+/g, '').replace(/\s+/g, ' ').trim();

function blocksText(blocks) {
  return (blocks || []).map(blockText).map(stripMd).filter(Boolean).join(' ');
}

// Text of an exercise (title, instructions, prompts) — included in lesson search.
function exerciseText(ex) {
  const d = ex.data || {};
  const parts = [ex.title, blocksText(d.intro), blocksText(d.prompt), blocksText(d.after)];
  (d.items || []).forEach(it => parts.push(blocksText(it.prompt)));
  (d.options || []).forEach(o => parts.push(stripMd(o)));
  return parts.filter(Boolean).join(' ');
}

function estimateMinutes(text) {
  return Math.max(2, Math.round(String(text).split(/\s+/).filter(Boolean).length / 160));
}

// Exercise data as a student may see it: no answer keys.
function publicExercise(ex) {
  const d = ex.data || {};
  const out = { id: ex.id, key: ex.key, type: ex.type, title: ex.title, intro: d.intro || [], after: d.after || [] };
  if (ex.type === 'short') {
    out.items = (d.items || []).map(it => ({ prompt: it.prompt || [], inputs: it.inputs || 1, rows: it.rows || 2 }));
    out.auto = (d.items || []).some(it => Array.isArray(it.answers) && it.answers.some(a => Array.isArray(a) && a.length));
  } else if (ex.type === 'order') {
    out.options = d.options || [];
  } else if (ex.type === 'choice') {
    out.questions = (d.questions || []).map(q => ({ prompt: q.prompt || '', options: q.options || [] }));
  } else if (ex.type === 'writing') {
    out.prompt = d.prompt || [];
    out.task = d.task === 'task2' ? 'task2' : 'task1';
    out.min_words = d.min_words || 0;
  }
  return out;
}

const norm = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
  .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

// Mark a submission. Returns { score, max, result, complete } where complete
// means every gradable part had an answer key (so no teacher review needed).
function markExercise(ex, answers) {
  const d = ex.data || {};
  if (ex.type === 'order') {
    const key = Array.isArray(d.answer_key) ? d.answer_key : null;
    const given = Array.isArray(answers?.order) ? answers.order.map(Number) : [];
    if (!key) return { score: null, max: null, result: null, complete: false };
    const result = key.map((optIdx, pos) => given[pos] === optIdx);
    return { score: result.filter(Boolean).length, max: key.length, result: { positions: result, key }, complete: true };
  }
  if (ex.type === 'choice') {
    const qs = d.questions || [];
    const given = Array.isArray(answers?.choices) ? answers.choices : [];
    const result = qs.map((q, i) => Number(given[i]) === Number(q.correct));
    return { score: result.filter(Boolean).length, max: qs.length, result: { correct: result, key: qs.map(q => q.correct) }, complete: true };
  }
  if (ex.type === 'short') {
    const items = d.items || [];
    const given = Array.isArray(answers?.items) ? answers.items : [];
    let score = 0; let max = 0; let complete = true;
    const result = items.map((it, i) => {
      const keys = Array.isArray(it.answers) ? it.answers : [];
      const n = it.inputs || 1;
      return Array.from({ length: n }, (_, j) => {
        const accepted = Array.isArray(keys[j]) ? keys[j].filter(Boolean) : [];
        if (!accepted.length) { complete = false; return null; }
        max += 1;
        const ok = accepted.some(a => norm(a) === norm(given[i]?.[j]));
        if (ok) score += 1;
        return ok;
      });
    });
    return { score: max ? score : null, max: max || null, result: { correct: result }, complete };
  }
  return { score: null, max: null, result: null, complete: false };
}

module.exports = { blockText, blocksText, exerciseText, estimateMinutes, publicExercise, markExercise, stripMd };
