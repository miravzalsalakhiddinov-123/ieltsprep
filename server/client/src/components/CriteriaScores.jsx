import { fmtBand } from '../utils/criteria';

// Read-only row of criterion bands + the overall band.
// items: [{ short, label, value }]
export default function CriteriaScores({ items, overall, overallLabel = 'Overall', compact = false }) {
  return (
    <div className={`crit-row${compact ? ' compact' : ''}`}>
      {items.map(it => (
        <div className="crit-cell" key={it.short} title={it.label}>
          <div className="crit-value">{fmtBand(it.value)}</div>
          <div className="crit-label">{it.short}</div>
        </div>
      ))}
      {overall !== undefined && (
        <div className="crit-cell overall">
          <div className="crit-value">{fmtBand(overall)}</div>
          <div className="crit-label">{overallLabel}</div>
        </div>
      )}
    </div>
  );
}
