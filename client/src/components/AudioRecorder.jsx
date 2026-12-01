import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, Trash2, Loader2 } from 'lucide-react';

const MAX_BYTES = 4 * 1024 * 1024;  // server limit (Vercel caps request bodies near 4.5 MB)
const MAX_SECONDS = 8 * 60;

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  // AAC/MP4 first: it plays on every browser including iPhone Safari.
  // WebM/Opus is the fallback (older Chrome/Firefox can only record that).
  for (const t of ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return '';
}

const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Record a voice note in the browser, or attach an audio file.
// Calls onChange(File | null). `existingSrc` shows an already-saved recording.
export default function AudioRecorder({ value, onChange, existingSrc, onRemoveExisting, disabled }) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const recRef = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const fileInput = useRef(null);

  useEffect(() => {
    if (!value) { setPreviewUrl(null); return undefined; }
    const url = URL.createObjectURL(value);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  useEffect(() => () => { clearInterval(timer.current); recRef.current?.stream?.getTracks().forEach(t => t.stop()); }, []);

  function accept(file) {
    if (!file) return;
    if (file.size > MAX_BYTES) { setError('That recording is over 4 MB. Keep voice notes under about 8 minutes.'); return; }
    setError('');
    onChange(file);
  }

  async function start() {
    setError('');
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      setError('This browser can’t record audio. Attach a file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
      chunks.current = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const type = rec.mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        accept(new File(chunks.current, `voice-feedback.${ext}`, { type: type.split(';')[0] }));
      };
      rec.start(1000);
      recRef.current = rec;
      setRecording(true);
      setSeconds(0);
      timer.current = setInterval(() => {
        setSeconds(s => {
          if (s + 1 >= MAX_SECONDS) stop();
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      setError('Microphone access was blocked. Allow it in the browser, or attach a file.');
    }
  }

  function stop() {
    clearInterval(timer.current);
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
    setRecording(false);
  }

  const showing = previewUrl || existingSrc;

  return (
    <div className="recorder">
      {recording ? (
        <div className="recorder-live">
          <span className="ap-live-dot" aria-hidden="true" />
          <span className="recorder-time">{fmt(seconds)}</span>
          <span className="recorder-hint">Recording… (max {MAX_SECONDS / 60} min)</span>
          <button type="button" className="btn danger sm" onClick={stop}><Square size={12} strokeWidth={2.6} fill="currentColor" /> Stop</button>
        </div>
      ) : showing ? (
        <div className="recorder-preview">
          <audio controls src={showing} preload="metadata" />
          <button type="button" className="btn secondary sm" disabled={disabled}
            onClick={() => { if (value) onChange(null); else onRemoveExisting?.(); }} aria-label="Remove recording">
            <Trash2 size={13} strokeWidth={2} /> Remove
          </button>
        </div>
      ) : (
        <div className="recorder-actions">
          <button type="button" className="btn secondary" onClick={start} disabled={disabled}><Mic size={14} strokeWidth={2.2} /> Record voice note</button>
          <button type="button" className="btn secondary" onClick={() => fileInput.current?.click()} disabled={disabled}><Upload size={14} strokeWidth={2.2} /> Attach file</button>
          <input ref={fileInput} type="file" accept="audio/*" hidden onChange={e => { accept(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}
      {disabled === 'uploading' && <div className="field-hint"><Loader2 size={12} className="spin" style={{ verticalAlign: -2 }} /> Uploading…</div>}
      {error && <div className="field-hint" style={{ color: 'var(--bad)' }}>{error}</div>}
    </div>
  );
}
