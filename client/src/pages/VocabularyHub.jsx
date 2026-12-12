import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Layers, Puzzle, Sprout, Rocket, Target, Type, Building2, Globe2, Briefcase, Languages, BookMarked } from 'lucide-react';
import { api } from '../api/client';
import { VocabBookCard } from './VocabBook';
import { MyDecksSection } from './MyVocab';

const ICONS = [BookOpen, Layers, Puzzle, Sprout, Rocket, Target, Type, Building2, Globe2, Briefcase];
const ACCENTS = ['#7c3aed', '#0ea5c8', '#e0a30a', '#e0403a', '#16a34a', '#db2777'];

export default function VocabularyHub() {
  const [categories, setCategories] = useState(null);
  const navigate = useNavigate();

  useEffect(() => { api.listVocabCategories().then(setCategories); }, []);

  return (
    <div className="vh">
      <div className="vh-head">
        <div>
          <span className="lessons-hero-eyebrow"><Languages size={12} strokeWidth={2.4} /> Vocab Trainer</span>
          <h1 className="vh-title">Vocabulary</h1>
        </div>
        <span className="vh-sub">The book, your own flashcards and topic word sets — all with flashcards and tests.</span>
      </div>

      <section className="vh-section">
        <div className="vh-section-head"><h2><BookOpen size={17} /> The book</h2></div>
        <VocabBookCard />
      </section>

      <MyDecksSection />

      {categories && categories.some(c => c.set_count > 0) && (
        <section className="vh-section">
          <div className="vh-section-head"><h2><BookMarked size={17} /> Word sets by topic</h2></div>
          <div className="vocab-hub-grid compact">
            {categories.filter(c => c.set_count > 0).map((c, i) => {
              const accent = ACCENTS[i % ACCENTS.length];
              const I = ICONS[i % ICONS.length];
              return (
                <button className="vh-topic" key={c.id} style={{ '--card-accent': accent }} onClick={() => navigate(`/vocabulary/${c.id}`)}>
                  <span className="vh-topic-icon"><I size={15} strokeWidth={2.2} /></span>
                  <span className="vh-topic-main">
                    <b>{c.name}</b>
                    {c.description && <small>{c.description}</small>}
                  </span>
                  <span className="vh-topic-count">{c.set_count} set{c.set_count === 1 ? '' : 's'}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      {categories === null && <div className="practice-card-skeleton" style={{ height: 80 }} />}
    </div>
  );
}
