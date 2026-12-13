import type { MouseEvent } from 'react';
import { winPercent, type Mark, type Score } from '../../../shared/review.js';

type Props = {
  /** Evaluation after each move, starting with the start position. */
  scores: Score[];
  marks: (Mark | null)[];
  ply: number;
  onSelect: (ply: number) => void;
};

/** The game's evaluation over time; click to jump to a move. */
export function EvalGraph({ scores, marks, ply, onSelect }: Props) {
  const n = Math.max(1, scores.length - 1);
  const points = scores.map((s, i) => [i, 100 - winPercent(s)] as const);
  const line = points.map(([x, y]) => `${x},${y.toFixed(2)}`).join(' ');
  const area = `0,100 ${line} ${n},100`;

  function pick(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    onSelect(Math.round(((e.clientX - rect.left) / rect.width) * n));
  }

  return (
    <div className="eval-graph" onClick={pick} role="img" aria-label="Evaluation graph. Click to jump to a move.">
      <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" aria-hidden="true">
        <polygon points={area} className="eval-graph-area" />
        <line x1="0" y1="50" x2={n} y2="50" className="eval-graph-mid" />
        <polyline points={line} className="eval-graph-line" />
        <line x1={ply} y1="0" x2={ply} y2="100" className="eval-graph-cursor" />
      </svg>
      {marks.map((m, i) =>
        m && m !== 'inaccuracy' ? (
          <span
            key={i}
            className={`eval-graph-dot dot-${m}`}
            style={{ left: `${((i + 1) / n) * 100}%`, top: `${points[i + 1][1]}%` }}
          />
        ) : null,
      )}
    </div>
  );
}
