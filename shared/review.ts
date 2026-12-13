/**
 * Game review maths, following the formulas Lichess publishes:
 * engine scores become winning chances, and a move's quality is how much of
 * the mover's winning chances it threw away.
 */
export type Score = { cp: number | null; mate: number | null }; // from White's point of view
export type Mark = 'inaccuracy' | 'mistake' | 'blunder';
type Side = 'w' | 'b';

/** White's winning chances, 0-100. */
export function winPercent({ cp, mate }: Score): number {
  if (mate !== null) return mate > 0 ? 100 : 0;
  const c = Math.max(-1000, Math.min(1000, cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** "+1.3", "-0.4", "M3" (White mates in 3), "-M2" (Black mates in 2). */
export function formatScore({ cp, mate }: Score): string {
  if (mate !== null) return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  const pawns = (cp ?? 0) / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function classify(drop: number): Mark | null {
  if (drop >= 30) return 'blunder';
  if (drop >= 20) return 'mistake';
  if (drop >= 10) return 'inaccuracy';
  return null;
}

/** Accuracy of one move from how much winning chance it lost (0-100). */
export function moveAccuracy(drop: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, drop)) - 3.1669));
}

export type GameReview = {
  /** One per move: the mark, or null for a fine move. */
  marks: (Mark | null)[];
  /** One per move: winning chances the mover lost. */
  drops: number[];
  accuracy: Record<Side, number>;
  counts: Record<Side, Record<Mark, number>>;
};

/**
 * `scores[i]` is the evaluation of the position after `i` moves (so there is one
 * more score than moves). `best[i]` is the engine's best move in position i, in UCI.
 */
export function reviewGame(scores: Score[], played: string[], best: (string | undefined)[], firstMover: Side = 'w'): GameReview {
  const marks: (Mark | null)[] = [];
  const drops: number[] = [];
  const acc: Record<Side, number[]> = { w: [], b: [] };
  const counts: Record<Side, Record<Mark, number>> = {
    w: { inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { inaccuracy: 0, mistake: 0, blunder: 0 },
  };
  for (let i = 0; i < played.length; i++) {
    const mover: Side = (i % 2 === 0) === (firstMover === 'w') ? 'w' : 'b';
    const before = winPercent(scores[i]);
    const after = winPercent(scores[i + 1]);
    const forMover = (w: number) => (mover === 'w' ? w : 100 - w);
    const drop = played[i] === best[i] ? 0 : Math.max(0, forMover(before) - forMover(after));
    const mark = classify(drop);
    marks.push(mark);
    drops.push(drop);
    acc[mover].push(moveAccuracy(drop));
    if (mark) counts[mover][mark] += 1;
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 100);
  return { marks, drops, accuracy: { w: mean(acc.w), b: mean(acc.b) }, counts };
}
