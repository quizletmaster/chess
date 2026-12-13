import type { PieceSymbol } from 'chess.js';

const START_COUNT: Record<Exclude<PieceSymbol, 'k'>, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<Exclude<PieceSymbol, 'k'>, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ORDER: Exclude<PieceSymbol, 'k'>[] = ['p', 'n', 'b', 'r', 'q'];

export type MaterialSummary = {
  /** Black pieces that White has taken, cheapest first. */
  capturedByWhite: PieceSymbol[];
  /** White pieces that Black has taken. */
  capturedByBlack: PieceSymbol[];
  /** White's material minus Black's (positive = White is ahead). */
  balance: number;
};

/** Works out captured pieces and the material balance from a FEN. */
export function materialFromFen(fen: string): MaterialSummary {
  const placement = fen.split(' ')[0];
  const counts = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of placement) {
    const lower = ch.toLowerCase();
    if (!(lower in VALUE)) continue;
    const color = ch === lower ? 'b' : 'w';
    counts[color][lower as keyof typeof VALUE] += 1;
  }

  const captured = (color: 'w' | 'b') => {
    const list: PieceSymbol[] = [];
    // Promotions can push a count above the starting number; treat that as nothing captured.
    for (const piece of ORDER) {
      const missing = Math.max(0, START_COUNT[piece] - counts[color][piece]);
      for (let i = 0; i < missing; i++) list.push(piece);
    }
    return list;
  };

  const score = (color: 'w' | 'b') => ORDER.reduce((sum, p) => sum + counts[color][p] * VALUE[p], 0);

  return {
    capturedByWhite: captured('b'),
    capturedByBlack: captured('w'),
    balance: score('w') - score('b'),
  };
}
