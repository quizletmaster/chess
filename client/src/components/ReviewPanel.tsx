import type { Move } from 'chess.js';
import type { Mark } from '../../../shared/review.js';
import { formatScore } from '../../../shared/review.js';
import { uciToSan, type ReviewResult } from '../engine/useReview';
import { EvalGraph } from './EvalGraph';

const MARK_WORD: Record<Mark, string> = { inaccuracy: 'an inaccuracy', mistake: 'a mistake', blunder: 'a blunder' };

type Props = {
  moves: Move[];
  ply: number;
  onSelectPly: (ply: number) => void;
  running: boolean;
  progress: number;
  result: ReviewResult | null;
  engineStatus: string;
  onStart: () => void;
  whiteName: string;
  blackName: string;
};

/** "Review with Stockfish": progress while it runs, then accuracy, the graph and a note on the current move. */
export function ReviewPanel({ moves, ply, onSelectPly, running, progress, result, engineStatus, onStart, whiteName, blackName }: Props) {
  if (!result) {
    return running ? (
      <div className="review-progress">
        <div className="small muted">
          {engineStatus === 'error'
            ? "Stockfish couldn't start."
            : `Stockfish is going through the game… move ${Math.max(1, Math.round(progress * (moves.length + 1)))} of ${moves.length + 1}`}
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
    ) : (
      <button type="button" className="button button-primary" onClick={onStart} disabled={moves.length === 0}>
        Review with Stockfish
      </button>
    );
  }

  const { review, scores, best } = result;
  const mark = ply > 0 ? review.marks[ply - 1] : null;
  const move = ply > 0 ? moves[ply - 1] : null;
  const moveLabel = move ? `${Math.ceil(ply / 2)}.${move.color === 'b' ? '..' : ''} ${move.san}` : '';
  const bestSan = move ? uciToSan(move.before, best[ply - 1]) : '';

  return (
    <div className="review">
      <div className="accuracy-row">
        {(['w', 'b'] as const).map((side) => {
          const c = review.counts[side];
          return (
            <div className="accuracy" key={side}>
              <div className="accuracy-name">
                <span className={`color-swatch swatch-${side === 'w' ? 'white' : 'black'}`} /> {side === 'w' ? whiteName : blackName}
              </div>
              <div className="accuracy-value">{Math.round(review.accuracy[side])}%</div>
              <div className="accuracy-counts small">
                <span className="mark-inaccuracy">{c.inaccuracy} ?!</span> <span className="mark-mistake">{c.mistake} ?</span>{' '}
                <span className="mark-blunder">{c.blunder} ??</span>
              </div>
            </div>
          );
        })}
      </div>
      <EvalGraph scores={scores} marks={review.marks} ply={ply} onSelect={onSelectPly} />
      <p className={`review-note ${mark ? `note-${mark}` : ''}`}>
        {ply === 0
          ? 'Start position. Use the arrows or click the graph to step through.'
          : mark
            ? `${moveLabel} was ${MARK_WORD[mark]}. ${bestSan} was better.`
            : `${moveLabel} · ${formatScore(scores[ply])}`}
      </p>
    </div>
  );
}
