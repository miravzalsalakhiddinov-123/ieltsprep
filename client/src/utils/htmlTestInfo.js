// Reads an uploaded test HTML file in the browser and guesses its title,
// which passage / part it is, and (for Listening) its audio link — so admins
// can drop in many files at once without typing each one.

const GENERIC = /^(ielts|academic|general training|reading|listening|test|practice|passage|part|section|questions?|answer|answers|time|instructions?|you should spend|read the text|complete|choose|write|look at|do the following|true|false|not given|yes|no|submit|check|timer|score|result|review|start|next|back)\b/i;
const NOISE = /\b(ielts|reading|listening|academic|general training|practice|mock|authentic|test|passage|part|section)\b\s*\d*\s*[-–—:|·]?/gi;

function clean(s) {
  return String(s || '').replace(/\s+/g, ' ').replace(/^[\s\-–—:|·.]+|[\s\-–—:|·.]+$/g, '').trim();
}
function tidyTitle(s) {
  let t = clean(s);
  if (t.length > 90) t = t.slice(0, 90).replace(/\s+\S*$/, '') + '…';
  // ALL CAPS → Title Case
  if (t.length > 3 && t === t.toUpperCase() && /[A-Z]/.test(t)) {
    t = t.toLowerCase().replace(/\b([a-z])/g, (m, c) => c.toUpperCase()).replace(/\b(Of|And|The|In|On|A|An|To|For|At|By|With)\b/g, w => w.toLowerCase()).replace(/^./, c => c.toUpperCase());
  }
  return t;
}
function good(t) {
  const c = clean(t);
  return c.length >= 3 && c.length <= 90 && !GENERIC.test(c) && !/^\d+([.)]|\s|$)/.test(c) && /[a-z]/i.test(c) && c.split(' ').length <= 14;
}

function partFromText(text, type) {
  const max = type === 'listening' ? 4 : 3;
  const m = text.match(type === 'listening'
    ? /\b(?:part|section|recording)\s*([1-4])\b/i
    : /\b(?:reading\s+)?passage\s*([1-3])\b/i);
  if (m) return Number(m[1]);
  const q = text.match(/questions?\s+(\d{1,2})\s*(?:[-–—]|to|and)\s*(\d{1,2})/i);
  if (q) {
    const a = Number(q[1]), b = Number(q[2]);
    if (type === 'listening') return Math.min(max, Math.floor((a - 1) / 10) + 1);
    if (b >= 38 && a >= 26) return 3;
    return a <= 13 ? 1 : a <= 27 ? 2 : 3;
  }
  return null;
}

function audioFrom(doc, html) {
  const el = doc.querySelector('audio[src], audio source[src], source[src$=".mp3"], source[src$=".m4a"]');
  if (el && /^https?:/i.test(el.getAttribute('src'))) return el.getAttribute('src');
  const m = html.match(/https?:\/\/(?:drive\.google\.com|docs\.google\.com)\/[^\s"'<>)]+/i) || html.match(/https?:\/\/[^\s"'<>)]+\.(?:mp3|m4a|wav|ogg)\b/i);
  return m ? m[0] : '';
}

// Title for a single passage: the heading right after "READING PASSAGE n" /
// "PART n", else a heading-like element, else the <title>, else the file name.
function findTitle(doc, type, fileName) {
  const body = doc.body;
  if (body) {
    const marker = type === 'listening' ? /^(part|section|recording)\s*[1-4]\b/i : /^(reading\s+)?passage\s*[1-3]\b/i;
    const blocks = Array.from(body.querySelectorAll('h1,h2,h3,h4,h5,p,div,span,strong,b,header,td'))
      .filter(e => e.children.length <= 2);
    for (let i = 0; i < blocks.length; i++) {
      const t = clean(blocks[i].textContent);
      if (!marker.test(t)) continue;
      // "READING PASSAGE 1: The History of Tea" in one line
      const rest = clean(t.replace(marker, ''));
      if (good(rest) && rest.length > 3) return tidyTitle(rest);
      for (let j = i + 1; j < Math.min(blocks.length, i + 12); j++) {
        const n = clean(blocks[j].textContent);
        if (!n || n === t || blocks[j].contains(blocks[i])) continue;
        if (good(n)) return tidyTitle(n);
      }
    }
    const pref = body.querySelectorAll('.passage-title, .title, .passage h1, .passage h2, .passage h3, [class*="title"], h1, h2, h3');
    for (const e of pref) {
      const t = clean(e.textContent);
      if (good(t)) return tidyTitle(t);
      const stripped = clean(t.replace(NOISE, ''));
      if (good(stripped) && stripped.length > 5) return tidyTitle(stripped);
    }
  }
  const tt = clean(doc.title || '');
  if (tt) {
    const stripped = clean(tt.replace(NOISE, ''));
    if (good(stripped)) return tidyTitle(stripped);
    if (good(tt)) return tidyTitle(tt);
  }
  return tidyTitle(String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(NOISE, ''));
}

export async function readTestInfo(file, type = 'reading') {
  const html = await file.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const text = clean(doc.body ? doc.body.textContent : '').slice(0, 20000);
  const title = findTitle(doc, type, file.name) || clean(file.name.replace(/\.[^.]+$/, ''));
  const part = partFromText(`${file.name} ${doc.title || ''} ${text}`, type);
  // "Test 12" / "Day 36" number in the name, used to keep bulk uploads in order
  const nm = (file.name.match(/(\d+)/) || [])[1];
  return { title, part, audio: type === 'listening' ? audioFrom(doc, html) : '', number: nm ? Number(nm) : null };
}
