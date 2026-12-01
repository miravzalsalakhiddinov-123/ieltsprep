import { Send, Award, LifeBuoy } from 'lucide-react';

const TELEGRAM = 'https://t.me/miravzalsalakhiddinov';

export default function About() {
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="section-head">
        <div>
          <div className="section-head-title">About</div>
        </div>
      </div>

      <div className="card about-creator" style={{ marginBottom: 16 }}>
        <div className="about-avatar" aria-hidden="true">M</div>
        <div className="about-creator-body">
          <div className="about-eyebrow">Created by</div>
          <div className="about-name">Miravzal Salakhiddinov</div>
          <div className="about-badge"><Award size={14} strokeWidth={2.2} /> IELTS 8.5</div>
          <a className="btn secondary about-link" href={TELEGRAM} target="_blank" rel="noopener noreferrer">
            <Send size={14} strokeWidth={2.2} /> t.me/miravzalsalakhiddinov
          </a>
        </div>
      </div>

      <div className="card about-help">
        <div className="about-help-icon"><LifeBuoy size={20} strokeWidth={2} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ margin: '0 0 4px' }}>Need help?</h3>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14 }}>Reach me out on Telegram — I'm happy to help.</p>
        </div>
        <a className="btn" href={TELEGRAM} target="_blank" rel="noopener noreferrer"><Send size={14} strokeWidth={2.2} /> Message me</a>
      </div>
    </div>
  );
}
