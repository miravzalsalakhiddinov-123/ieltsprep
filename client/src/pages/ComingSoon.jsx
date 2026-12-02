import { useParams, useNavigate } from 'react-router-dom';
import { Sparkles, ArrowLeft } from 'lucide-react';
import { buildNav, useNavSettings } from '../components/navConfig';

// Shown for sidebar sections the admin marked "Coming soon".
export default function ComingSoon({ item: given }) {
  const { key } = useParams();
  const navigate = useNavigate();
  const nav = buildNav(useNavSettings());
  const item = given || nav.flatMap(g => g.items).find(it => it.key === key);
  const Icon = item?.icon || Sparkles;
  return (
    <div className="soon-page">
      <div className="soon-card">
        <div className="soon-icon"><Icon size={30} strokeWidth={1.9} /><span className="soon-spark"><Sparkles size={14} strokeWidth={2.4} /></span></div>
        <div className="soon-kicker">Coming soon</div>
        <h1 className="soon-title">{item?.label || 'New section'}</h1>
        <p className="soon-text">{item?.note || 'We’re working on this section. It will open here soon — check back later!'}</p>
        <button type="button" className="btn secondary" onClick={() => navigate('/dashboard')}><ArrowLeft size={14} /> Back to dashboard</button>
      </div>
    </div>
  );
}
