// Converts a browser recording (webm/opus, mp4…) to a mono MP3 that plays
// everywhere (Telegram, phones, Windows). 10 minutes ≈ 3.5 MB at 48 kbps.
import { Mp3Encoder } from '@breezystack/lamejs';

const RATE = 24000;
const KBPS = 48;

export async function toMp3(blob, onProgress = () => {}) {
  const raw = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  let decoded;
  try { decoded = await ctx.decodeAudioData(raw.slice(0)); } finally { ctx.close?.(); }
  // mix down + resample in one go
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  const pcm = rendered.getChannelData(0);
  const enc = new Mp3Encoder(1, RATE, KBPS);
  const parts = [];
  const block = 1152 * 20;
  const ints = new Int16Array(block);
  for (let i = 0; i < pcm.length; i += block) {
    const n = Math.min(block, pcm.length - i);
    for (let j = 0; j < n; j++) {
      const v = Math.max(-1, Math.min(1, pcm[i + j]));
      ints[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const out = enc.encodeBuffer(n === block ? ints : ints.subarray(0, n));
    if (out.length) parts.push(new Uint8Array(out));
    if ((i / block) % 25 === 0) { onProgress(i / pcm.length); await new Promise(r => setTimeout(r, 0)); }
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  onProgress(1);
  return { blob: new Blob(parts, { type: 'audio/mpeg' }), seconds: decoded.duration };
}
