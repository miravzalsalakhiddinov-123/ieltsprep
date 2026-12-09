import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Sparkles, Check, Lock, X, Gift, ArrowRight, Headphones, BookOpen, PenLine, GraduationCap, BookMarked, Target, AudioLines } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

// Free trial for first-time visitors (guests). Keeps what the guest has used,
// shows the sign-up prompt whenever something is locked (the API sends a
// 'trial-block' event from anywhere), and a one-time welcome.
const TrialContext = createContext({ isGuest: false });
export const useTrial = () => useContext(TrialContext);

const AREA_COPY = {
  reading: ['Reading test', 'Reading tests'],
  listening: ['Listening test', 'Listening tests'],
  writing: ['Writing task', 'Writing tasks'],
  trainer: ['Trainer task', 'Trainer tasks'],
  dictation: ['dictation', 'dictations'],
  memory: ['memory reading text', 'memory reading texts'],
  vocab_set: ['vocabulary set', 'vocabulary sets'],
  vocab_book_words: ['word of the vocabulary book', 'words of the vocabulary book'],
  speaking_sim: ['Speaking simulation', 'Speaking simulations'],
  samples: ['sample answer', 'sample answers'],
  course_lessons: ['lesson per course', 'lessons of every course'],
  grammar: ['grammar unit', 'grammar units']
};
export const areaLabel = (area, n) => (AREA_COPY[area] || ['item', 'items'])[n === 1 ? 0 : 1];
const WELCOME_KEY = 'ielts_trial_welcome_v1';

export function TrialProvider({ children }) {
  const { user } = useAuth();
  const isGuest = user?.role === 'guest';
  const [status, setStatus] = useState(null);
  const [prompt, setPrompt] = useState(null);      // { code, area, message }
  const [welcome, setWelcome] = useState(false);
  const location = useLocation();

  const refresh = useCallback(() => {
    if (!isGuest) { setStatus(null); return Promise.resolve(); }
    return api.trialStatus().then(setStatus).catch(() => {});
  }, [isGuest]);
  useEffect(() => { refresh(); }, [refresh, location.pathname]);

  useEffect(() => {
    if (!isGuest) return;
    try { if (!localStorage.getItem(WELCOME_KEY)) setWelcome(true); } catch { /* ignore */ }
  }, [isGuest]);

  useEffect(() => {
    const onBlock = e => { setPrompt(e.detail || {}); refresh(); };
    window.addEventListener('trial-block', onBlock);
    return () => window.removeEventListener('trial-block', onBlock);
  }, [refresh]);

  const value = useMemo(() => {
    const used = (area) => (status?.used?.[area] || []);
    const limit = (area) => status?.limits?.[area] ?? 0;
    return {
      isGuest, status, refresh,
      limit, used,
      left: (area) => Math.max(0, limit(area) - used(area).length),
      hasUsed: (area, ref) => used(area).includes(String(ref)),
      // a guest can open this item: already opened, or a free one is left
      // Reading/Listening: only the first test(s) of the list are free
      isFirstOnly: (area) => !!status?.free?.[area],
      canOpen: (area, ref) => !isGuest || !status || used(area).includes(String(ref))
        || (status.free?.[area] ? status.free[area].includes(String(ref)) : used(area).length < limit(area)),
      ask: (p) => setPrompt(p || { code: 'signup_required' })
    };
  }, [isGuest, status, refresh]);

  return (
    <TrialContext.Provider value={value}>
      {children}
      {prompt && <SignupPrompt prompt={prompt} status={status} isGuest={isGuest} onClose={() => setPrompt(null)} />}
      {welcome && isGuest && status && !prompt && (
        <WelcomeModal status={status} onClose={() => { setWelcome(false); try { localStorage.setItem(WELCOME_KEY, '1'); } catch { /* ignore */ } }} />
      )}
    </TrialContext.Provider>
  );
}

function unlockList(t) {
  const T = t || {};
  return [
    [Headphones, `All ${T.listening || ''} Listening and ${T.reading || ''} Reading tests — instant scores, Analysis Studio`.replace(/ {2,}/g, ' ')],
    [PenLine, 'Writing and Speaking checked by your teacher'],
    [Target, `Full mock tests${T.mocks ? ` (${T.mocks})` : ''} and the Listening & Reading Trainer`],
    [BookMarked, `The ${T.vocab_words ? T.vocab_words.toLocaleString() + '-word ' : ''}“Vocabulary = Success” book`],
    [GraduationCap, 'Courses, planner, study timer and progress analytics']
  ];
}

function SignupPrompt({ prompt, status, isGuest, onClose }) {
  const navigate = useNavigate();
  const go = (to) => { onClose(); navigate(to); };
  // A registered student who reached the end of a course preview: just explain.
  if (!isGuest) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal-panel trial-modal small" onClick={e => e.stopPropagation()}>
          <div className="trial-icon"><Lock size={22} /></div>
          <h3>{prompt.code === 'preview_locked' ? 'This lesson is in the full course' : 'Not available yet'}</h3>
          <p>{prompt.message}</p>
          <div className="trial-actions"><button className="btn" onClick={onClose}>OK</button></div>
        </div>
      </div>
    );
  }
  const limit = prompt.area ? status?.limits?.[prompt.area] : null;
  const title = prompt.code === 'trial_limit' && prompt.area
    ? (limit ? `You’ve used your free ${limit === 1 ? areaLabel(prompt.area, 1) : `${limit} ${areaLabel(prompt.area, limit)}`}` : `${areaLabel(prompt.area, 2)[0].toUpperCase()}${areaLabel(prompt.area, 2).slice(1)} need a free account`)
    : prompt.code === 'preview_locked' ? 'That lesson is in the full course' : 'Create your free account';
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel trial-modal" onClick={e => e.stopPropagation()}>
        <button className="cadm-mini trial-x" onClick={onClose} aria-label="Close"><X size={15} /></button>
        <div className="trial-icon"><Sparkles size={22} /></div>
        <h3>{title}</h3>
        <p className="trial-msg">{prompt.message || 'Sign up free to unlock everything.'}</p>
        <div className="trial-unlocks">
          <strong>With a free account:</strong>
          {unlockList(status?.totals).map(([I, t], i) => <span key={i}><Check size={14} /> {t}</span>)}
        </div>
        <div className="trial-keep"><Gift size={15} /> Everything you’ve done as a guest is kept — scores, examples and lessons.</div>
        <div className="trial-actions">
          <button className="btn trial-cta" onClick={() => go('/signup')}>Create free account <ArrowRight size={16} /></button>
          <button className="btn secondary" onClick={() => go('/login')}>I have an account</button>
        </div>
        <button className="trial-later" onClick={onClose}>Maybe later — keep exploring</button>
      </div>
    </div>
  );
}

function WelcomeModal({ status, onClose }) {
  const navigate = useNavigate();
  const L = status.limits || {};
  const items = [
    [Headphones, L.listening === 1 ? 'A full Listening test' : `${L.listening} Listening tests`],
    [BookOpen, L.reading === 1 ? 'A full Reading test' : `${L.reading} Reading tests`],
    [PenLine, `${L.writing} Writing task${L.writing === 1 ? '' : 's'}`],
    [GraduationCap, `The first ${L.course_lessons} lessons of every course`],
    [BookMarked, `${L.vocab_book_words} words of the vocabulary book + flashcards`],
    [PenLine, `${L.grammar} Grammar Bank units with quizzes`],
    [Target, `${L.trainer} Trainer task${L.trainer === 1 ? '' : 's'}`],
    [AudioLines, `${L.speaking_sim} Speaking test simulation`]
  ].filter(([, t]) => !/^0 |first 0 /.test(t));
  return (
    <div className="modal-overlay">
      <div className="modal-panel trial-modal welcome" onClick={e => e.stopPropagation()}>
        <div className="trial-icon big"><Gift size={26} /></div>
        <h3>Welcome! Try it free — no sign-up</h3>
        <p className="trial-msg">Explore a bit of everything. When you’re ready, create a free account to unlock it all — your progress comes with you.</p>
        <div className="trial-free-grid">
          {items.map(([I, t], i) => <span key={i}><I size={16} /> {t}</span>)}
        </div>
        <div className="trial-actions">
          <button className="btn trial-cta" onClick={onClose}>Start exploring <ArrowRight size={16} /></button>
          <button className="btn secondary" onClick={() => { onClose(); navigate('/signup'); }}>Create free account</button>
        </div>
        <Link className="trial-later" to="/login" onClick={onClose}>I already have an account — log in</Link>
      </div>
    </div>
  );
}

// Slim bar on every student page while exploring as a guest.
export function GuestBanner() {
  const { isGuest, status } = useTrial();
  const navigate = useNavigate();
  if (!isGuest) return null;
  const areas = ['listening', 'reading', 'writing', 'trainer', 'speaking_sim'];
  const total = status ? areas.reduce((a, k) => a + (status.limits?.[k] || 0), 0) : 0;
  const usedN = status ? areas.reduce((a, k) => a + Math.min(status.limits?.[k] || 0, (status.used?.[k] || []).length), 0) : 0;
  return (
    <section className="guest-banner">
      <span className="guest-banner-ic"><Sparkles size={16} /></span>
      <span className="guest-banner-text">
        <strong>You’re on a free trial</strong>
        <small>Sign up free to unlock everything — your progress is kept.</small>
      </span>
      {status && total > 0 && (
        <span className="guest-banner-meter" title={`${usedN} of ${total} free tests tried`}>
          <span className="guest-banner-meter-num"><b>{total - usedN}</b> free tests left</span>
          <span className="guest-banner-bar"><span style={{ width: `${(usedN / total) * 100}%` }} /></span>
        </span>
      )}
      <span className="guest-banner-actions">
        <button className="btn secondary sm" onClick={() => navigate('/login')}>Log in</button>
        <button className="btn sm" onClick={() => navigate('/signup')}>Create free account</button>
      </span>
    </section>
  );
}

// "Try these for free" checklist on the dashboard.
export function TrialChecklist() {
  const { isGuest, status } = useTrial();
  const navigate = useNavigate();
  if (!isGuest || !status) return null;
  const u = a => (status.used?.[a] || []).length > 0;
  const steps = [
    { done: u('listening'), icon: Headphones, title: 'Take a Listening test', to: '/practice?skill=listening' },
    { done: u('reading'), icon: BookOpen, title: 'Take a Reading test', to: '/practice?skill=reading' },
    { done: u('vocab_book_words'), icon: BookMarked, title: 'Start the vocabulary book', to: '/vocabulary/book' },
    { done: u('trainer'), icon: Target, title: 'Learn a question type in the Trainer', to: '/trainer' },
    { done: u('course_lessons'), icon: GraduationCap, title: 'Open a free course lesson', to: '/courses' },
    { done: u('grammar'), icon: PenLine, title: 'Learn a rule in the Grammar Bank', to: '/grammar' },
    { done: u('speaking_sim'), icon: AudioLines, title: 'Try the Speaking test simulation', to: '/speaking-writing?tab=speaking&view=simulation' }
  ];
  const n = steps.filter(s => s.done).length;
  return (
    <div className="card trial-check">
      <div className="trial-check-head">
        <div>
          <strong><Gift size={16} /> Try these for free</strong>
          <span>{n} of {steps.length} tried · no sign-up needed</span>
        </div>
        <button className="btn sm" onClick={() => navigate('/signup')}>Create free account <ArrowRight size={14} /></button>
      </div>
      <div className="trial-steps">
        {steps.map((s, i) => (
          <button key={i} className={`trial-step${s.done ? ' done' : ''}`} onClick={() => navigate(s.to)}>
            <span className="trial-step-ic">{s.done ? <Check size={15} strokeWidth={3} /> : <s.icon size={15} />}</span>
            <span>{s.title}</span>
            <ArrowRight size={14} className="trial-step-go" />
          </button>
        ))}
      </div>
    </div>
  );
}
