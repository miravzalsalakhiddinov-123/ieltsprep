import { useEffect, useState } from 'react';
import { Library } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PenSquare, Lightbulb, ArrowRight, Newspaper } from 'lucide-react';
import { api } from '../api/client';

export default function LessonsHub() {
  const [counts, setCounts] = useState({ sample: null, mini_lesson: null });
  const [posts, setPosts] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.listLessons().then(rows => {
      setCounts({
        sample: rows.filter(r => r.kind !== 'mini_lesson').length,
        mini_lesson: rows.filter(r => r.kind === 'mini_lesson').length
      });
    }).catch(() => setCounts({ sample: 0, mini_lesson: 0 }));
    api.listBlogPosts(3).then(setPosts).catch(() => setPosts([]));
  }, []);

  const go = to => ({ role: 'link', tabIndex: 0, onClick: () => navigate(to), onKeyDown: e => e.key === 'Enter' && navigate(to) });
  const plural = (n, w) => (n === null || n === undefined ? '…' : `${n} ${w}${n === 1 ? '' : 's'}`);

  const CARDS = [
    { to: '/lessons/samples', title: 'Samples', sub: 'Full-band model answers, task by task.', Icon: PenSquare, accent: 'var(--accent)', badge: plural(counts.sample, 'sample') },
    { to: '/lessons/mini-lessons', title: 'Mini-Lessons', sub: 'Short strategy, grammar and technique tips.', Icon: Lightbulb, accent: 'var(--accent-2)', badge: plural(counts.mini_lesson, 'lesson') },
    { to: '/blog', title: 'Blog', sub: 'Stories, tips and updates from your teacher.', Icon: Newspaper, accent: 'var(--warn)', badge: posts === null ? '…' : posts.length ? 'New posts' : 'No posts yet' }
  ];

  return (
    <div>
      <div className="lessons-hero">
        <span className="lessons-hero-eyebrow"><Library size={12} strokeWidth={2.4} /> Study Library</span>
        <div className="welcome-title">Learn</div>
        <div className="welcome-sub">Model answers, short lessons and your teacher's blog, all in one place.</div>
      </div>

      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        {CARDS.map(c => (
          <div key={c.to} className="card hub-choice" {...go(c.to)}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
              <div className="hub-card-icon" style={{ '--card-accent': c.accent, width: 48, height: 48, borderRadius: 14 }}>
                <c.Icon size={20} strokeWidth={2} color={c.accent} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3 style={{ margin: '0 0 4px' }}>{c.title}</h3>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>{c.sub}</p>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
              <span className="hub-card-badge" style={{ '--card-accent': c.accent }}>{c.badge}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 700, color: c.accent }}>
                Browse <ArrowRight size={14} strokeWidth={2} />
              </span>
            </div>
          </div>
        ))}
      </div>

      {posts && posts.length > 0 && (
        <div className="card">
          <div className="sw-list-head">
            <h3 style={{ margin: 0 }} className="icon-text"><Newspaper size={16} strokeWidth={2.2} style={{ color: 'var(--warn)' }} /> Latest from the blog</h3>
            <button className="btn secondary sm" onClick={() => navigate('/blog')}>All posts <ArrowRight size={13} strokeWidth={2.2} /></button>
          </div>
          <div className="learn-posts">
            {posts.map(p => (
              <button type="button" key={p.id} className="learn-post" onClick={() => navigate('/blog')}>
                <span className="learn-post-title">{p.title}</span>
                <span className="learn-post-date">{new Date(p.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
