import type { Chess, Color } from 'chess.js';

export type Result = '1-0' | '0-1' | '1/2-1/2';
export type Termination =
  | 'checkmate'
  | 'resignation'
  | 'timeout'
  | 'stalemate'
  | 'repetition'
  | 'insufficient'
  | 'fifty-move'
  | 'agreement';

export type GameOver = { result: Result; termination: Termination };

/** Game-ending conditions that come from the position itself. */
export function detectGameOver(chess: Chess): GameOver | null {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', termination: 'checkmate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', termination: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', termination: 'insufficient' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', termination: 'repetition' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', termination: 'fifty-move' };
  return null;
}

/**
 * Whether `color` still has enough material to deliver mate. A bare king, or
 * king plus a single bishop or knight, cannot - so running out of time against
 * it is a draw instead of a loss.
 */
export function hasMatingMaterial(chess: Chess, color: Color): boolean {
  let minors = 0;
  for (const row of chess.board()) {
    for (const square of row) {
      if (!square || square.color !== color) continue;
      if (square.type === 'p' || square.type === 'r' || square.type === 'q') return true;
      if (square.type === 'b' || square.type === 'n') minors += 1;
    }
  }
  return minors >= 2;
}

export function timeoutResult(chess: Chess, flagged: Color): GameOver {
  const opponent: Color = flagged === 'w' ? 'b' : 'w';
  if (!hasMatingMaterial(chess, opponent)) return { result: '1/2-1/2', termination: 'timeout' };
  return { result: flagged === 'w' ? '0-1' : '1-0', termination: 'timeout' };
}

export function resignResult(resigning: Color): GameOver {
  return { result: resigning === 'w' ? '0-1' : '1-0', termination: 'resignation' };
}

const REASONS: Record<Termination, string> = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  repetition: 'by repetition',
  insufficient: 'by insufficient material',
  'fifty-move': 'by the 50-move rule',
  agreement: 'by agreement',
};

/** Human-readable outcome from one player's point of view. */
export function describeOutcome(over: GameOver, perspective: Color) {
  if (over.result === '1/2-1/2') {
    const reason = over.termination === 'timeout' ? 'timeout vs insufficient material' : REASONS[over.termination].replace('by ', '');
    return { outcome: 'draw' as const, title: 'Draw', reason };
  }
  const whiteWon = over.result === '1-0';
  const won = (perspective === 'w') === whiteWon;
  return {
    outcome: won ? ('win' as const) : ('loss' as const),
    title: won ? 'You won!' : 'You lost',
    reason: `${whiteWon ? 'White' : 'Black'} won ${REASONS[over.termination]}`,
  };
}

export function terminationLabel(termination: string): string {
  return REASONS[termination as Termination]?.replace('by ', '') ?? termination;
}
