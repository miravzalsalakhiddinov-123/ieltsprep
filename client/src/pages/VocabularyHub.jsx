import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Layers, Puzzle, Sprout, Rocket, Target, Type, Building2, Globe2, Briefcase, Languages, BookMarked } from 'lucide-react';
import { api } from '../api/client';
import { VocabBookCard } from './VocabBook';

const ICONS = [BookOpen, Layers, Puzzle, Sprout, Rocket, Target, Type, Building2, Globe2, Briefcase];
const ACCENTS = ['#7c3aed', '#0ea5c8', '#e0a30a', '#e0403a', '#16a34a', '#db2777'];

export default function VocabularyHub() {
  const [categories, setCategories] = useState(null);
  const navigate = useNavigate();

  useEffect(() => { api.listVocabCategories().then(setCategories); }, []);

  return (
    <div>
      <div className="lessons-hero">
        <span className="lessons-hero-eyebrow"><Languages size={12} strokeWidth={2.4} /> Vocab Trainer</span>
        <div className="welcome-title">Vocabulary</div>
        <div className="welcome-sub">Work through the book word by word, or pick a category below.</div>
      </div>

      <VocabBookCard />

      {categories === null && <div className="vocab-hub-grid">{[0, 1, 2, 3].map(i => <div className="practice-card-skeleton" key={i} style={{ height: 130 }} />)}</div>}

      {categories && categories.length === 0 && false && (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon"><BookMarked size={22} strokeWidth={2} /></div>
            <div className="empty-state-title">No categories yet</div>
            <div className="empty-state-sub">Ask your teacher to add some vocabulary categories to get started.</div>
          </div>
        </div>
      )}

      <div className="vocab-hub-grid">
        {categories && categories.map((c, i) => {
          const accent = ACCENTS[i % ACCENTS.length];
          const empty = c.set_count === 0;
          return (
            <div
              className={`vocab-hub-card${empty ? ' empty' : ''}`}
              key={c.id}
              style={{ '--card-accent': accent }}
              onClick={() => !empty && navigate(`/vocabulary/${c.id}`)}
            >
              <div className="vocab-hub-card-bar" />
              <div className="vocab-hub-card-body">
                <div className="vocab-hub-card-icon">{(() => { const I = ICONS[i % ICONS.length]; return <I size={16} strokeWidth={2.2} />; })()}</div>
                <div className="vocab-hub-card-title">{c.name}</div>
                {c.description && <div className="vocab-hub-card-desc">{c.description}</div>}
                {empty
                  ? <span className="vocab-hub-card-badge soon">Coming soon</span>
                  : <span className="vocab-hub-card-badge">{c.set_count} set{c.set_count === 1 ? '' : 's'}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
