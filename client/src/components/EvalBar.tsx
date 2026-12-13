import { formatScore, winPercent, type Score } from '../../../shared/review.js';

/** Vertical bar showing who is better: the ivory part is White's share. */
export function EvalBar({ score, orientation }: { score: Score | null; orientation: 'white' | 'black' }) {
  const white = score ? winPercent(score) : 50;
  const label = score ? formatScore(score).replace('+', '') : '';
  // The number sits at the end of the leading side, like on most chess sites.
  const whiteAhead = white >= 50;
  const atBottom = whiteAhead === (orientation === 'white');
  return (
    <div className={`eval-bar ${orientation === 'white' ? 'white-bottom' : 'white-top'}`} role="img" aria-label={`Evaluation ${label || 'unknown'}`}>
      <div className="eval-fill" style={{ height: `${white}%` }} />
      <span className={`eval-text ${whiteAhead ? 'on-ivory' : 'on-dark'} ${atBottom ? 'at-bottom' : 'at-top'}`}>{label}</span>
    </div>
  );
}
