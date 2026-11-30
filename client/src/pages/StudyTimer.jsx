import { useEffect, useState } from 'react';
import { Play, Pause, Square, SkipForward, Settings2, ChevronDown } from 'lucide-react';
import { api } from '../api/client';
import { useStudyTimer, STUDY_SKILLS, MODES, fmtClock } from '../context/StudyTimerContext';
import { StudyTiles, WeekChart, SkillBreakdown, RecentSessions } from '../components/StudyReport';

const R = 108;
const C = 2 * Math.PI * R;

export default function StudyTimer() {
  const t = useStudyTimer();
  const [summary, setSummary] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = () => api.studySummary().then(setSummary).catch(() => setSummary({ totals: {}, week: [], by_skill: [], recent: [] }));
  useEffect(() => { load(); }, [t.loggedTick]);

  const progress = 1 - t.remainingMs / t.durationMs;
  const skill = STUDY_SKILLS.find(s => s.key === t.skill) || STUDY_SKILLS[0];
  const ringColor = t.mode === 'focus' ? skill.color : 'var(--ok)';
  const started = t.running || t.remainingMs < t.durationMs;
  const longEvery = t.settings.longEvery || 4;

  async function deleteSession(s) {
    if (!confirm('Delete this study session?')) return;
    await api.deleteStudySession(s.id);
    load();
  }

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Study Timer</div>
          <div className="section-head-sub">Focus in Pomodoro blocks and see how much you really study each day and week.</div>
        </div>
      </div>

      <div className="study-layout">
        <div className="card study-timer-card">
          <div className="seg-tabs study-modes">
            {Object.entries(MODES).map(([k, l]) => (
              <button key={k} className={'seg-tab' + (t.mode === k ? ' active' : '')} onClick={() => t.mode !== k && t.setMode(k)}>{l}</button>
            ))}
          </div>

          <div className="study-ring">
            <svg viewBox="0 0 240 240" aria-hidden="true">
              <circle cx="120" cy="120" r={R} fill="none" stroke="var(--surface-alt)" strokeWidth="12" />
              <circle cx="120" cy="120" r={R} fill="none" stroke={ringColor} strokeWidth="12" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={C * (1 - Math.max(0, Math.min(1, progress)))}
                transform="rotate(-90 120 120)" style={{ transition: 'stroke-dashoffset .5s linear, stroke .2s' }} />
            </svg>
            <div className="study-ring-inner">
              <div className="study-ring-time" aria-live="polite">{fmtClock(t.remainingMs)}</div>
              <div className="study-ring-label">{t.mode === 'focus' ? skill.label : MODES[t.mode]}</div>
            </div>
          </div>

          <div className="study-cycles" title={`Long break after ${longEvery} focus blocks`}>
            {Array.from({ length: longEvery }, (_, i) => <span key={i} className={i < (t.cycles % longEvery) ? 'on' : ''} />)}
            <em>{t.cycles} focus block{t.cycles === 1 ? '' : 's'} done</em>
          </div>

          {t.mode === 'focus' && (
            <div className="study-skills" role="radiogroup" aria-label="What are you studying?">
              {STUDY_SKILLS.map(s => (
                <button key={s.key} type="button" role="radio" aria-checked={t.skill === s.key}
                  className={'study-skill' + (t.skill === s.key ? ' active' : '')} style={{ '--chip': s.color }}
                  onClick={() => t.setSkill(s.key)}>
                  <i />{s.label}
                </button>
              ))}
            </div>
          )}

          <div className="study-controls">
            {t.running
              ? <button className="btn study-main-btn" onClick={t.pause}><Pause size={16} strokeWidth={2.4} fill="currentColor" /> Pause</button>
              : <button className="btn study-main-btn" onClick={t.start}><Play size={16} strokeWidth={2.4} fill="currentColor" /> {started ? 'Resume' : 'Start'}</button>}
            <button className="btn secondary" onClick={t.skip} title={t.mode === 'focus' ? 'Finish this block early and take a break' : 'Skip the break'}><SkipForward size={15} strokeWidth={2.2} /> {t.mode === 'focus' ? 'Finish early' : 'Skip break'}</button>
            {started && <button className="btn secondary" onClick={t.stop} title="Stop and save the time studied"><Square size={13} strokeWidth={2.4} fill="currentColor" /> Stop</button>}
          </div>
          <div className="field-hint" style={{ textAlign: 'center' }}>Focus time is saved when a block ends, or when you stop after at least a minute. The timer keeps running while you use other pages.</div>

          <button type="button" className="dropdown-toggle study-settings-toggle" onClick={() => setSettingsOpen(o => !o)}>
            <span className="icon-text"><Settings2 size={14} strokeWidth={2.2} /> Timer settings</span>
            <ChevronDown size={16} strokeWidth={2.2} className={settingsOpen ? 'dropdown-chevron open' : 'dropdown-chevron'} />
          </button>
          {settingsOpen && (
            <div className="study-settings">
              {[['focus', 'Focus (min)', 5, 120], ['short', 'Short break', 1, 30], ['long', 'Long break', 5, 60], ['longEvery', 'Long break every', 2, 8]].map(([k, l, min, max]) => (
                <label key={k} className="crit-input">
                  <span className="crit-input-label">{l}</span>
                  <input className="input" type="number" min={min} max={max} value={t.settings[k]}
                    onChange={e => { const v = Math.max(min, Math.min(max, Number(e.target.value) || min)); t.setSettings({ [k]: v }); }} style={{ width: 86 }} />
                </label>
              ))}
              <label className="crit-input">
                <span className="crit-input-label">Start breaks automatically</span>
                <input type="checkbox" checked={!!t.settings.autoBreak} onChange={e => t.setSettings({ autoBreak: e.target.checked })} />
              </label>
            </div>
          )}
        </div>

        <div className="study-report">
          <StudyTiles totals={summary?.totals} />
          <div className="card" style={{ marginBottom: 16 }}>
            <h3>This week</h3>
            {summary ? <WeekChart week={summary.week} /> : <div className="test-item-skeleton" style={{ height: 220 }} />}
          </div>
          <div className="grid grid-2">
            <div className="card">
              <h3>By skill</h3>
              <SkillBreakdown bySkill={summary?.by_skill} />
            </div>
            <div className="card">
              <h3>Recent sessions</h3>
              <RecentSessions recent={summary?.recent} onDelete={deleteSession} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
