import { describe, expect, it } from 'vitest';
import { DEFAULT_GLICKO } from './glicko2.js';
import { OnlineError, abort, answerDraw, applyMove, checkFlag, clocksAt, newOnlineGame, offerDraw, ratingAfter, resign } from './online.js';

const player = (id: string) => ({ id, name: id, glicko: DEFAULT_GLICKO });
const game = (tc = '3+2', rated = true) =>
  newOnlineGame({ id: 'g1', white: player('alice'), black: player('bob'), timeControl: tc, rated, now: 0 });

describe('online games', () => {
  it('plays legal moves in turn and runs the clocks', () => {
    let g = game();
    g = applyMove(g, 'w', 'e2e4', 1_000);
    expect(g.clock.running).toBe('b');
    expect(clocksAt(g, 1_000).white).toBe(180_000); // White's first move is free
    g = applyMove(g, 'b', 'e7e5', 6_000); // Black took 5s, gets +2s
    expect(g.clock.black).toBe(177_000);
    expect(() => applyMove(g, 'b', 'd7d5', 7_000)).toThrow(OnlineError); // not Black's turn
    expect(() => applyMove(g, 'w', 'e1e3', 7_000)).toThrow('Illegal move.');
    expect(g.version).toBe(2);
  });

  it("ends on checkmate and rates the game", () => {
    let g = game();
    let t = 0;
    for (const [side, m] of [['w', 'f2f3'], ['b', 'e7e5'], ['w', 'g2g4'], ['b', 'd8h4']] as const) g = applyMove(g, side, m, (t += 1000));
    expect(g).toMatchObject({ status: 'over', result: '0-1', termination: 'checkmate' });
    expect(g.ratingDiff!.black).toBeGreaterThan(0);
    expect(g.ratingDiff!.white).toBe(-g.ratingDiff!.black);
    expect(ratingAfter(g, 'b').rating).toBeGreaterThan(1500);
  });

  it('flags the player who runs out of time', () => {
    let g = game('1+0');
    g = applyMove(g, 'w', 'e2e4', 0);
    expect(checkFlag(g, 59_000)).toBeNull();
    const flagged = checkFlag(g, 60_001)!;
    expect(flagged).toMatchObject({ status: 'over', result: '1-0', termination: 'timeout' });
  });

  it('aborts early, resigns later', () => {
    let g = game();
    g = applyMove(g, 'w', 'e2e4', 0);
    expect(resign(g, 'b', 10)).toMatchObject({ status: 'aborted', result: null });
    g = applyMove(g, 'b', 'e7e5', 10);
    expect(() => abort(g, 'w', 20)).toThrow('Too late to abort.');
    expect(resign(g, 'w', 20)).toMatchObject({ status: 'over', result: '0-1', termination: 'resignation' });
  });

  it('handles draw offers', () => {
    let g = applyMove(applyMove(game(), 'w', 'e2e4', 0), 'b', 'e7e5', 10);
    g = offerDraw(g, 'w');
    expect(g.drawOffer).toBe('w');
    expect(() => answerDraw(g, 'w', true, 20)).toThrow(OnlineError);
    expect(answerDraw(g, 'b', false, 20).drawOffer).toBeNull();
    expect(answerDraw(g, 'b', true, 20)).toMatchObject({ status: 'over', result: '1/2-1/2', termination: 'agreement' });
  });

  it('casual games do not change ratings', () => {
    const g = resign(applyMove(applyMove(game('3+2', false), 'w', 'e2e4', 0), 'b', 'e7e5', 1), 'w', 2);
    expect(g.ratingDiff).toBeNull();
  });
});
