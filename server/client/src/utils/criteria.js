// Writing & speaking criteria + the school's band rounding.
// Must match server/routes/writing.js and server/routes/speaking.js.

export const WRITING_CRITERIA = [
  { key: 'ta', short: { task1: 'TA', task2: 'TR' }, label: { task1: 'Task Achievement', task2: 'Task Response' } },
  { key: 'cc', short: { task1: 'CC', task2: 'CC' }, label: { task1: 'Coherence & Cohesion', task2: 'Coherence & Cohesion' } },
  { key: 'lr', short: { task1: 'LR', task2: 'LR' }, label: { task1: 'Lexical Resource', task2: 'Lexical Resource' } },
  { key: 'gra', short: { task1: 'GRA', task2: 'GRA' }, label: { task1: 'Grammatical Range & Accuracy', task2: 'Grammatical Range & Accuracy' } }
];

export const SPEAKING_CRITERIA = [
  { key: 'fc', short: 'FC', label: 'Fluency & Coherence' },
  { key: 'lr', short: 'LR', label: 'Lexical Resource' },
  { key: 'gra', short: 'GRA', label: 'Grammatical Range & Accuracy' },
  { key: 'pr', short: 'P', label: 'Pronunciation' }
];

// 0, 0.5, … 9 — for the criterion pickers.
export const BAND_STEPS = Array.from({ length: 19 }, (_, i) => i / 2);

// Overall writing/speaking bands round DOWN to the half band (6.75 → 6.5).
export function floorHalf(avg) {
  if (avg == null || Number.isNaN(avg)) return null;
  return Math.floor(avg * 2 + 1e-9) / 2;
}

const isBand = v => v !== '' && v != null && !Number.isNaN(Number(v));

function taskAvg(criteria) {
  if (!criteria) return null;
  const vals = ['ta', 'cc', 'lr', 'gra'].map(k => criteria[k]);
  if (!vals.every(isBand)) return null;
  return vals.reduce((a, b) => a + Number(b), 0) / 4;
}

// Task 2 counts twice as much as Task 1 in the overall writing band.
export function writingBands(tasks, hasTask1, hasTask2) {
  const a1 = hasTask1 ? taskAvg(tasks?.task1?.criteria) : null;
  const a2 = hasTask2 ? taskAvg(tasks?.task2?.criteria) : null;
  let overall = null;
  if ((!hasTask1 || a1 != null) && (!hasTask2 || a2 != null) && (hasTask1 || hasTask2)) {
    overall = hasTask1 && hasTask2 ? (a1 + 2 * a2) / 3 : (hasTask1 ? a1 : a2);
  }
  return { task1: floorHalf(a1), task2: floorHalf(a2), overall: floorHalf(overall) };
}

export function speakingOverall(s) {
  const vals = ['fc', 'lr', 'gra', 'pr'].map(k => s?.[k]);
  if (!vals.every(isBand)) return null;
  return floorHalf(vals.reduce((a, b) => a + Number(b), 0) / 4);
}

export const fmtBand = v => (v == null || v === '' ? '—' : Number(v).toFixed(1));
