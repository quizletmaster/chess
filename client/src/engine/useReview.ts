import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { useEffect, useState } from 'react';
import { reviewGame, type GameReview, type Score } from '../../../shared/review.js';
import { useEngine } from './useEngine';

export type ReviewResult = {
  /** Evaluation after each move (index 0 = start position). */
  scores: Score[];
  /** Engine's best move in each position, in UCI. */
  best: (string | undefined)[];
  review: GameReview;
};

/** Runs Stockfish over every position of a game, once `start()` is called. */
export function useGameReview(moves: Move[], autoStart = false) {
  const [requested, setRequested] = useState(autoStart);
  const { engine, status } = useEngine(requested);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ReviewResult | null>(null);

  useEffect(() => {
    if (!engine || !requested || result || moves.length === 0) return;
    let cancelled = false;
    (async () => {
      const fens = [moves[0]?.before ?? DEFAULT_POSITION, ...moves.map((m) => m.after)];
      const scores: Score[] = [];
      const best: (string | undefined)[] = [];
      for (let i = 0; i < fens.length; i++) {
        if (cancelled) return;
        const c = new Chess(fens[i]);
        if (c.isCheckmate()) {
          scores.push({ cp: null, mate: c.turn() === 'w' ? -1 : 1 });
          best.push(undefined);
        } else if (c.isGameOver()) {
          scores.push({ cp: 0, mate: null });
          best.push(undefined);
        } else {
          const [line] = await engine.analyse(fens[i], { depth: 11 });
          scores.push(line ? { cp: line.cp, mate: line.mate } : { cp: 0, mate: null });
          best.push(line?.pv[0]);
        }
        setProgress((i + 1) / fens.length);
      }
      if (cancelled) return;
      const firstMover = new Chess(fens[0]).turn();
      setResult({ scores, best, review: reviewGame(scores, moves.map((m) => m.lan), best, firstMover) });
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [engine, requested, result, moves]);

  return {
    start: () => setRequested(true),
    running: requested && !result,
    progress,
    result,
    engineStatus: status,
  };
}

/** UCI move -> SAN in the given position (or the UCI string if it doesn't fit). */
export function uciToSan(fen: string, uci: string | undefined) {
  if (!uci) return '';
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
}
