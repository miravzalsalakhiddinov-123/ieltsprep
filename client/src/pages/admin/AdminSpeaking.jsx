import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarX, Check, Clock, Mic, Pencil, Trash2, Volume2, Loader2, MessageSquarePlus } from 'lucide-react';
import { api } from '../../api/client';
import AudioRecorder from '../../components/AudioRecorder';
import { SPEAKING_CRITERIA, BAND_STEPS, speakingOverall, fmtBand } from '../../utils/criteria';

const fmtDateTime = d => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDate = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
function toLocalInput(d) {
  const x = new Date(d); const pad = n => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
const today = () => new Date().toLocaleDateString('en-CA');

const STATUS_BADGE = {
  pending: ['pending', 'Waiting'], confirmed: ['reviewed', 'Confirmed'], declined: ['neutral', 'Declined'],
  completed: ['neutral', 'Done'], cancelled: ['neutral', 'Cancelled by student']
};

function RequestRow({ r, onChanged, onFeedback }) {
  const [mode, setMode] = useState(null); // confirm | decline
  const [when, setWhen] = useState(toLocalInput(r.scheduled_at || r.preferred_at));
  const [note, setNote] = useState(r.admin_note || '');
  const [busy, setBusy] = useState(false);
  const [badgeCls, badgeLabel] = STATUS_BADGE[r.status] || STATUS_BADGE.pending;

  async function act(action) {
    setBusy(true);
    try {
      await api.actOnSpeakingRequest(r.id, { action, scheduled_at: action === 'confirm' ? new Date(when).toISOString() : undefined, admin_note: note.trim() });
      setMode(null);
      onChanged();
    } finally { setBusy(false); }
  }

  return (
    <div className={`req-item ${r.status}`}>
      <div className="req-item-main">
        <div style={{ fontWeight: 700 }}>{r.student_name}</div>
        <div className="req-item-when"><Clock size={13} strokeWidth={2.2} /> {fmtDateTime(r.status === 'confirmed' && r.scheduled_at ? r.scheduled_at : r.preferred_at)}
          <span className={`badge ${badgeCls}`} style={{ marginLeft: 6 }}>{badgeLabel}</span>
          {r.has_feedback && <span className="badge accent" style={{ marginLeft: 4 }}>Feedback given</span>}
        </div>
        {r.status === 'confirmed' && r.scheduled_at && new Date(r.scheduled_at).getTime() !== new Date(r.preferred_at).getTime() && (
          <div className="req-item-note">Student asked for {fmtDateTime(r.preferred_at)}</div>
        )}
        {r.note && <div className="req-item-note muted">Student: {r.note}</div>}
        {r.admin_note && <div className="req-item-note">You: {r.admin_note}</div>}
        {mode && (
          <div className="req-act-form">
            {mode === 'confirm' && (
              <div className="field" style={{ marginBottom: 8 }}><label>Session time (change it to suggest another time)</label>
                <input className="input" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></div>
            )}
            <div className="field" style={{ marginBottom: 8 }}><label>Message to the student (optional)</label>
              <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder={mode === 'confirm' ? 'e.g. Room 3, or the Zoom link' : 'e.g. I’m away that day — try Thursday?'} /></div>
            <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
              <button className={`btn sm${mode === 'decline' ? ' danger' : ''}`} disabled={busy} onClick={() => act(mode)}>{mode === 'confirm' ? 'Confirm & notify' : 'Decline & notify'}</button>
              <button className="btn secondary sm" onClick={() => setMode(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      {!mode && (
        <div className="row-actions req-item-actions">
          {(r.status === 'pending' || r.status === 'confirmed') && (
            <>
              <button className="btn sm" onClick={() => setMode('confirm')}><CalendarCheck size={13} strokeWidth={2.2} /> {r.status === 'confirmed' ? 'Reschedule' : 'Confirm'}</button>
              {r.status === 'pending' && <button className="btn secondary sm" onClick={() => setMode('decline')}><CalendarX size={13} strokeWidth={2.2} /> Decline</button>}
            </>
          )}
          {r.status !== 'declined' && r.status !== 'cancelled' && !r.has_feedback && (
            <button className="btn secondary sm" onClick={() => onFeedback(r)}><MessageSquarePlus size={13} strokeWidth={2.2} /> Feedback</button>
          )}
          {r.status === 'confirmed' && <button className="btn secondary sm" onClick={() => api.actOnSpeakingRequest(r.id, { action: 'complete' }).then(onChanged)}><Check size={13} strokeWidth={2.4} /> Done</button>}
        </div>
      )}
    </div>
  );
}

const EMPTY_FORM = { student_id: '', request_id: '', session_date: '', fc: '', lr: '', gra: '', pr: '', comments: '' };

function FeedbackForm({ students, initial, editing, onSaved, onCancel }) {
  const [f, setF] = useState(initial);
  const [audio, setAudio] = useState(null);
  const [removeExisting, setRemoveExisting] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(initial); setAudio(null); setRemoveExisting(false); setError(''); }, [initial]);
  const overall = speakingOverall(f);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!f.student_id) { setError('Choose a student.'); return; }
    if (overall == null) { setError('Give all four criteria a band.'); return; }
    const fd = new FormData();
    ['student_id', 'request_id', 'session_date', 'fc', 'lr', 'gra', 'pr', 'comments'].forEach(k => { if (f[k] !== '' && f[k] != null) fd.append(k, String(f[k])); });
    if (audio) fd.append('audio', audio);
    if (editing && removeExisting && !audio) fd.append('remove_audio', '1');
    setBusy(true);
    try {
      if (editing) await api.updateSpeakingFeedback(editing.id, fd);
      else await api.createSpeakingFeedback(fd);
      onSaved();
    } catch (err) {
      setError(err.message || 'Could not save.');
    } finally { setBusy(false); }
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h3 className="icon-text" style={{ gap: 8 }}><Mic size={16} strokeWidth={2.2} style={{ color: 'var(--accent)' }} /> {editing ? 'Edit speaking feedback' : 'Give speaking feedback'}</h3>
      {error && <div className="error-text">{error}</div>}
      <div className="grid grid-2" style={{ gap: 12 }}>
        <div className="field" style={{ marginBottom: 0 }}><label>Student</label>
          <select className="input" value={f.student_id} disabled={!!editing} onChange={e => setF({ ...f, student_id: e.target.value, request_id: '' })}>
            <option value="">Select student…</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></div>
        <div className="field" style={{ marginBottom: 0 }}><label>Session date</label>
          <input className="input" type="date" value={f.session_date || ''} onChange={e => setF({ ...f, session_date: e.target.value })} /></div>
      </div>
      <div className="crit-inputs speaking" style={{ marginTop: 14 }}>
        {SPEAKING_CRITERIA.map(c => (
          <label className="crit-input" key={c.key}>
            <span className="crit-input-label"><b>{c.short}</b> {c.label}</span>
            <select className="input" value={f[c.key] ?? ''} onChange={e => setF({ ...f, [c.key]: e.target.value })}>
              <option value="">—</option>
              {BAND_STEPS.map(b => <option key={b} value={b}>{b.toFixed(1)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="studio-bands" style={{ marginTop: 12 }}>
        <div className="overall"><span>Overall speaking band</span><strong>{fmtBand(overall)}</strong></div>
      </div>
      <div className="field-hint" style={{ marginBottom: 14 }}>Average of the four criteria, rounded down to the half band.</div>
      <div className="field"><label>Comments</label>
        <textarea className="input" rows={4} value={f.comments || ''} onChange={e => setF({ ...f, comments: e.target.value })} placeholder="What went well, what to improve, useful phrases…" /></div>
      <div className="field"><label>Voice feedback</label>
        <AudioRecorder value={audio} onChange={setAudio}
          existingSrc={editing?.has_audio && !removeExisting ? `/api/speaking/feedback/${editing.id}/audio` : null}
          onRemoveExisting={() => setRemoveExisting(true)} />
      </div>
      <div className="row-actions" style={{ justifyContent: 'flex-start' }}>
        <button className="btn" disabled={busy}>{busy ? <><Loader2 size={14} className="spin" /> Saving…</> : editing ? 'Save changes' : 'Send to student'}</button>
        {onCancel && <button type="button" className="btn secondary" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

export default function AdminSpeaking() {
  const [tab, setTab] = useState('requests');
  const [show, setShow] = useState('open');
  const [requests, setRequests] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [students, setStudents] = useState([]);
  const [formInit, setFormInit] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);

  const loadReq = () => api.speakingRequests(show).then(setRequests).catch(() => setRequests([]));
  const loadFb = () => api.speakingFeedback().then(setFeedback).catch(() => setFeedback([]));
  useEffect(() => { setRequests(null); loadReq(); }, [show]);
  useEffect(() => { loadFb(); api.listStudents().then(setStudents).catch(() => {}); }, []);

  const pendingCount = useMemo(() => (requests || []).filter(r => r.status === 'pending').length, [requests]);

  function startFeedback(r) {
    setEditing(null);
    // Session date defaults to the booked day, or today if the booking is still ahead.
    const booked = new Date(r.scheduled_at || r.preferred_at).toLocaleDateString('en-CA');
    setFormInit({ ...EMPTY_FORM, student_id: String(r.user_id), request_id: String(r.id), session_date: booked > today() ? today() : booked });
    setTab('feedback');
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function editFeedback(f) {
    setEditing(f);
    setFormInit({ student_id: String(f.user_id), request_id: f.request_id ? String(f.request_id) : '', session_date: f.session_date ? String(f.session_date).slice(0, 10) : '', fc: f.fc, lr: f.lr, gra: f.gra, pr: f.pr, comments: f.comments || '' });
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  async function removeFeedback(f) {
    if (!confirm(`Delete this feedback for ${f.student_name}? Their speaking band from it is removed too.`)) return;
    await api.deleteSpeakingFeedback(f.id);
    loadFb();
  }

  return (
    <div>
      <div className="topbar-row">
        <div>
          <div className="welcome-title">Speaking</div>
          <div className="welcome-sub">Confirm session requests and give students band scores, comments and voice feedback.</div>
        </div>
        <div className="seg-tabs">
          <button className={'seg-tab' + (tab === 'requests' ? ' active' : '')} onClick={() => setTab('requests')}>
            Requests {pendingCount > 0 && <span className="seg-tab-count">{pendingCount}</span>}
          </button>
          <button className={'seg-tab' + (tab === 'feedback' ? ' active' : '')} onClick={() => setTab('feedback')}>Feedback</button>
        </div>
      </div>

      {tab === 'requests' && (
        <div className="card">
          <div className="sw-list-head" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>{show === 'open' ? 'Waiting & upcoming' : 'All requests'}</h3>
            <div className="seg-tabs">
              <button className={'seg-tab' + (show === 'open' ? ' active' : '')} onClick={() => setShow('open')}>Open</button>
              <button className={'seg-tab' + (show === 'all' ? ' active' : '')} onClick={() => setShow('all')}>All</button>
            </div>
          </div>
          {requests === null && <div className="test-item-skeleton" />}
          {requests && requests.length === 0 && <div className="ct-empty">No {show === 'open' ? 'open ' : ''}requests.</div>}
          <div className="req-list">
            {(requests || []).map(r => <RequestRow key={r.id} r={r} onChanged={() => { loadReq(); loadFb(); }} onFeedback={startFeedback} />)}
          </div>
        </div>
      )}

      {tab === 'feedback' && (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <FeedbackForm
            students={students}
            initial={formInit}
            editing={editing}
            onSaved={() => { setEditing(null); setFormInit({ ...EMPTY_FORM }); loadFb(); loadReq(); }}
            onCancel={editing || formInit.student_id ? () => { setEditing(null); setFormInit({ ...EMPTY_FORM }); } : null}
          />
          <div className="card">
            <h3>Feedback given ({feedback?.length ?? 0})</h3>
            <table className="simple-table">
              <thead><tr><th>Student</th><th>Date</th>{SPEAKING_CRITERIA.map(c => <th key={c.key}>{c.short}</th>)}<th>Overall</th><th></th></tr></thead>
              <tbody>
                {feedback === null && <tr><td colSpan={8} style={{ color: 'var(--text-muted)' }}>Loading…</td></tr>}
                {feedback && feedback.length === 0 && <tr><td colSpan={8} style={{ color: 'var(--text-muted)' }}>None yet.</td></tr>}
                {(feedback || []).map(f => (
                  <tr key={f.id}>
                    <td style={{ fontWeight: 600 }}>{f.student_name}{f.has_audio && <Volume2 size={12} strokeWidth={2.4} style={{ marginLeft: 6, color: 'var(--accent)', verticalAlign: -1 }} />}</td>
                    <td style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{fmtDate(f.session_date || f.created_at)}</td>
                    {SPEAKING_CRITERIA.map(c => <td key={c.key}>{fmtBand(f[c.key])}</td>)}
                    <td style={{ fontWeight: 800, color: 'var(--accent)' }}>{fmtBand(f.overall)}</td>
                    <td><div className="row-actions">
                      <button className="btn secondary sm" onClick={() => editFeedback(f)} aria-label="Edit"><Pencil size={12} strokeWidth={2} /></button>
                      <button className="btn danger sm" onClick={() => removeFeedback(f)} aria-label="Delete"><Trash2 size={12} strokeWidth={2} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
