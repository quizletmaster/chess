import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { PUZZLES, checkSolution, pickPuzzle, solverColor } from './puzzles.js';

const toMove = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

describe('puzzle set', () => {
  it('has a good number of puzzles across difficulties', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(100);
    const kinds = new Set(PUZZLES.map((p) => p.kind));
    for (const k of ['mateIn1', 'mateIn2', 'mateIn3', 'advantage']) expect(kinds.has(k as never)).toBe(true);
    const ratings = PUZZLES.map((p) => p.rating);
    expect(Math.min(...ratings)).toBeLessThan(1000);
    expect(Math.max(...ratings)).toBeGreaterThan(1800);
  });

  it('every puzzle is legal, has unique ids, and its solution is accepted', () => {
    const ids = new Set<string>();
    for (const p of PUZZLES) {
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      const c = new Chess(p.fen);
      for (const m of p.moves) c.move(toMove(m)); // throws if illegal
      if (p.kind.startsWith('mate')) expect(c.isCheckmate()).toBe(true);
      const solver = p.moves.filter((_, i) => i % 2 === 1);
      expect(checkSolution(p, solver)).toBe(true);
      expect(new Chess(p.fen).turn()).not.toBe(solverColor(p));
    }
  });

  it('rejects a wrong move', () => {
    const p = PUZZLES.find((x) => x.kind === 'advantage')!;
    const c = new Chess(p.fen);
    c.move(toMove(p.moves[0]));
    const wrong = c.moves({ verbose: true }).find((m) => m.lan !== p.moves[1])!;
    const solver = p.moves.filter((_, i) => i % 2 === 1);
    expect(checkSolution(p, [wrong.lan, ...solver.slice(1)])).toBe(false);
  });

  it('picks unsolved puzzles near the rating', () => {
    const p = pickPuzzle(1500, new Set(), () => 0);
    expect(Math.abs(p.rating - 1500)).toBeLessThan(300);
    const done = new Set(PUZZLES.map((x) => x.id).filter((id) => id !== PUZZLES[0].id));
    expect(pickPuzzle(2500, done).id).toBe(PUZZLES[0].id);
  });
});
