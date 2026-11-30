// Raw score (correct answers out of 40) -> IELTS band.
// Listening / Academic Reading rows 4.0-9.0 follow the official conversion chart
// the school uses (e.g. Listening 10-12 = 4, Academic Reading 30-32 = 7). Same tables the
// browser uses when it auto-scores a CDI test (see TestRunner.jsx), so paper
// and CDI results are converted identically.
const TABLES = {
  listening: [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5]],
  academic:  [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5]],
  general:   [[40, 9], [39, 8.5], [37, 8], [36, 7.5], [34, 7], [32, 6.5], [30, 6], [27, 5.5], [23, 5], [19, 4.5], [15, 4], [12, 3.5], [9, 3]]
};

function rawToBand(raw, kind) {
  if (raw == null || Number.isNaN(Number(raw))) return null;
  const table = TABLES[kind] || TABLES.academic;
  for (const [min, band] of table) if (Number(raw) >= min) return band;
  return 1;
}

// Official overall rounding: average of the section bands, to the nearest
// half band (.25 -> up to .5, .75 -> up to next whole).
function roundBand(avg) {
  if (avg == null || Number.isNaN(avg)) return null;
  return Math.round(avg * 2) / 2;
}

module.exports = { rawToBand, roundBand };

// Writing and speaking overall bands are rounded DOWN to the half band below
// (6.75 -> 6.5, 6.25 -> 6.0), as the school requires. The small epsilon stops
// floating-point noise (e.g. 6.4999999) from dropping a full half band.
function floorHalf(avg) {
  if (avg == null || Number.isNaN(avg)) return null;
  return Math.floor(avg * 2 + 1e-9) / 2;
}

// Valid single-criterion band: 0–9 in half steps.
function isBand(v) {
  const n = Number(v);
  return v !== '' && v != null && !Number.isNaN(n) && n >= 0 && n <= 9 && Math.round(n * 2) === n * 2;
}

module.exports.floorHalf = floorHalf;
module.exports.isBand = isBand;
