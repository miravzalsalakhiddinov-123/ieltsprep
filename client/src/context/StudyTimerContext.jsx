import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';

// Pomodoro timer shared by the whole student area, so it keeps running while
// the student moves between pages (and survives a reload — state lives in
// localStorage). Each finished focus block is logged to the server; stopping
// early logs the time actually studied if it's at least a minute. Sessions
// that fail to send (offline) are queued and retried.

const StudyTimerContext = createContext(null);
const KEY = 'ielts-study-timer';
const QUEUE_KEY = 'ielts-study-queue';

export const STUDY_SKILLS = [
  { key: 'reading', label: 'Reading', color: 'var(--accent)' },
  { key: 'listening', label: 'Listening', color: 'var(--accent-2)' },
  { key: 'writing', label: 'Writing', color: 'var(--warn)' },
  { key: 'speaking', label: 'Speaking', color: '#a855f7' },
  { key: 'vocabulary', label: 'Vocabulary', color: '#2e9aa6' },
  { key: 'other', label: 'Other', color: 'var(--text-muted)' }
];

export const MODES = { focus: 'Focus', short: 'Short break', long: 'Long break' };
const DEFAULT_SETTINGS = { focus: 25, short: 5, long: 15, longEvery: 4, autoBreak: true };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') return { ...fresh(), ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } };
  } catch (_) { /* ignore */ }
  return fresh();
}
function fresh(settings = DEFAULT_SETTINGS, skill = 'reading') {
  return { mode: 'focus', skill, running: false, startedAt: null, elapsedMs: 0, cycles: 0, settings };
}

function readQueue() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (_) { return []; } }
function writeQueue(q) { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-50))); } catch (_) { /* ignore */ } }

function chime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = [660, 880, 990][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.4);
    });
    setTimeout(() => ctx.close?.(), 1200);
  } catch (_) { /* ignore */ }
}

export function StudyTimerProvider({ children }) {
  const [state, setState] = useState(load);
  const [now, setNow] = useState(Date.now());
  const [loggedTick, setLoggedTick] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { /* ignore */ } }, [state]);

  const durationMs = m => (state.settings[m] || DEFAULT_SETTINGS[m]) * 60 * 1000;
  const elapsed = state.elapsedMs + (state.running && state.startedAt ? now - state.startedAt : 0);
  const remainingMs = Math.max(0, durationMs(state.mode) - elapsed);

  const flush = useCallback(async () => {
    const q = readQueue();
    if (!q.length) return;
    const left = [];
    for (const item of q) {
      try { await api.logStudySession(item); } catch (err) {
        // 4xx = the server rejected it for good; keep only likely-network failures.
        if (!/at least|Unknown|Invalid|1 minute/i.test(err.message || '')) left.push(item);
      }
    }
    writeQueue(left);
    setLoggedTick(t => t + 1);
  }, []);

  const log = useCallback((skill, seconds, endedAt) => {
    if (seconds < 60) return;
    writeQueue([...readQueue(), { skill, seconds: Math.round(seconds), ended_at: new Date(endedAt).toISOString() }]);
    flush();
  }, [flush]);

  useEffect(() => { flush(); }, [flush]);

  // Finish the current block: log focus time, move to the next mode.
  const complete = useCallback((endedAt) => {
    const s = stateRef.current;
    if (s.mode === 'focus') {
      log(s.skill, s.settings.focus * 60, endedAt);
      const cycles = s.cycles + 1;
      const next = cycles % (s.settings.longEvery || 4) === 0 ? 'long' : 'short';
      const auto = s.settings.autoBreak;
      setState({ ...s, mode: next, cycles, running: auto, startedAt: auto ? Date.now() : null, elapsedMs: 0 });
    } else {
      setState({ ...s, mode: 'focus', running: false, startedAt: null, elapsedMs: 0 });
    }
    chime();
    try {
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(s.mode === 'focus' ? 'Focus block done — take a break' : 'Break over — ready to focus?');
      }
    } catch (_) { /* ignore */ }
  }, [log]);

  // Tick while running; also catches a block that ended while the tab was closed.
  useEffect(() => {
    if (!state.running) return undefined;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [state.running]);

  useEffect(() => {
    if (state.running && remainingMs <= 0) {
      const endedAt = state.startedAt + (durationMs(state.mode) - state.elapsedMs);
      complete(Math.min(endedAt, Date.now()));
    }
  }, [state.running, remainingMs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show the countdown in the tab title while running.
  useEffect(() => {
    const base = document.title.replace(/^\d+:\d\d · [^|]+\| /, '');
    if (state.running) {
      const m = Math.floor(remainingMs / 60000); const sec = Math.floor((remainingMs % 60000) / 1000);
      document.title = `${m}:${String(sec).padStart(2, '0')} · ${MODES[state.mode]} | ${base}`;
    } else {
      document.title = base;
    }
  }, [state.running, state.mode, Math.floor(remainingMs / 1000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const api_ = useMemo(() => ({
    start() {
      if (stateRef.current.running) return;
      setNow(Date.now());
      // Functional update so a setSkill() called just before start() isn't lost.
      setState(s => (s.running ? s : { ...s, running: true, startedAt: Date.now() }));
      try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (_) { /* ignore */ }
    },
    pause() {
      const s = stateRef.current;
      if (!s.running) return;
      setState({ ...s, running: false, startedAt: null, elapsedMs: s.elapsedMs + (Date.now() - s.startedAt) });
    },
    // Stop and log whatever focus time has been studied (≥ 1 min).
    stop() {
      const s = stateRef.current;
      const el = s.elapsedMs + (s.running && s.startedAt ? Date.now() - s.startedAt : 0);
      if (s.mode === 'focus') log(s.skill, el / 1000, Date.now());
      setState({ ...s, mode: 'focus', running: false, startedAt: null, elapsedMs: 0 });
    },
    // Jump to the next block (logs the focus time done so far).
    skip() {
      const s = stateRef.current;
      const el = s.elapsedMs + (s.running && s.startedAt ? Date.now() - s.startedAt : 0);
      if (s.mode === 'focus') {
        log(s.skill, el / 1000, Date.now());
        const cycles = el >= 60000 ? s.cycles + 1 : s.cycles;
        setState({ ...s, mode: cycles % (s.settings.longEvery || 4) === 0 && cycles > 0 ? 'long' : 'short', cycles, running: false, startedAt: null, elapsedMs: 0 });
      } else {
        setState({ ...s, mode: 'focus', running: false, startedAt: null, elapsedMs: 0 });
      }
    },
    setMode(mode) {
      const s = stateRef.current;
      if (s.running && !confirm('Switch mode? The current block will be reset.')) return;
      setState({ ...s, mode, running: false, startedAt: null, elapsedMs: 0 });
    },
    setSkill(skill) { setState(s => ({ ...s, skill })); },
    setSettings(patch) { setState(s => ({ ...s, settings: { ...s.settings, ...patch } })); }
  }), [log]);

  const value = { ...state, remainingMs, durationMs: durationMs(state.mode), loggedTick, ...api_ };
  return <StudyTimerContext.Provider value={value}>{children}</StudyTimerContext.Provider>;
}

export function useStudyTimer() {
  return useContext(StudyTimerContext);
}

export function fmtClock(ms) {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60); const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtDuration(sec) {
  const s = Math.round(sec || 0);
  const h = Math.floor(s / 3600); const m = Math.round((s % 3600) / 60);
  if (h && m === 60) return `${h + 1}h`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
