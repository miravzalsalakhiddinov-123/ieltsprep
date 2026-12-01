import { ArrowRight } from 'lucide-react';

// Centered "choose your skill" cards — used by Listening & Reading and by
// Speaking & Writing so both sections open the same way.
// items: [{ key, label, Icon, color, meta, pills: [string], note, onClick }]
export default function SkillPicker({ title = 'Choose your skill', sub = 'Select a skill to start practising', kicker, items }) {
  return (
    <div className="skill-pick">
      <div className="skill-pick-head">
        {kicker && <div className="skill-pick-kicker">{kicker}</div>}
        <h1 className="skill-pick-title">{title}</h1>
        <div className="skill-pick-sub">{sub}</div>
      </div>
      <div className="skill-pick-grid">
        {items.map(it => (
          <button type="button" key={it.key} className="skill-pick-card" style={{ '--card-accent': it.color }} onClick={it.onClick}>
            <span className="skill-pick-icon"><it.Icon size={28} strokeWidth={2} /></span>
            <span className="skill-pick-label">{it.label}</span>
            {it.meta && <span className="skill-pick-meta">{it.meta}</span>}
            <span className="skill-pick-pills">
              {(it.pills || []).filter(Boolean).map((p, i) => <span key={i} className={`skill-pick-pill${i ? ' soft' : ''}`}>{p}</span>)}
            </span>
            {it.note && <span className="skill-pick-note">{it.note}</span>}
            <span className="skill-pick-go" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.2} /></span>
          </button>
        ))}
      </div>
    </div>
  );
}
