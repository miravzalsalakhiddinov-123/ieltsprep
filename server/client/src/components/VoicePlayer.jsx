import { useState } from 'react';
import { Download, Volume2 } from 'lucide-react';

// <audio> for teacher voice feedback, with a download link as a fallback for
// browsers that can't play the recording's format inline.
export default function VoicePlayer({ src, label = 'Voice feedback' }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="voice-player">
      <div className="voice-card-head"><Volume2 size={15} strokeWidth={2.2} /> {label}</div>
      {!failed && <audio controls preload="metadata" src={src} onError={() => setFailed(true)} />}
      {failed && <div className="voice-player-fail">This browser can't play the recording here.</div>}
      <a className="voice-player-dl" href={src} download>
        <Download size={13} strokeWidth={2.2} /> {failed ? 'Download the recording' : 'Download'}
      </a>
    </div>
  );
}
