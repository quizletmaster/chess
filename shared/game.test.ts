import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { createClock, flaggedSide, formatClock, pauseClock, pressClock, remaining, startClock } from './clock.js';
import { materialFromFen } from './material.js';
import { describeOutcome, detectGameOver, hasMatingMaterial, timeoutResult } from './status.js';

describe('clock', () => {
  it('charges thinking time to the side to move and adds the increment', () => {
    let clock = createClock(3, 2); // 3+2
    clock = startClock(clock, 'b', 0); // after White's first move
    expect(remaining(clock, 'b', 5_000)).toBe(175_000);
    expect(remaining(clock, 'w', 5_000)).toBe(180_000);

    clock = pressClock(clock, 5_000); // Black moves after 5s
    expect(clock.black).toBe(177_000); // 180 - 5 + 2
    expect(clock.running).toBe('w');

    clock = pressClock(clock, 15_000); // White thinks 10s
    expect(clock.white).toBe(172_000);
    expect(clock.running).toBe('b');
  });

  it('detects a flag and pauses', () => {
    let clock = startClock(createClock(1, 0), 'b', 0);
    expect(flaggedSide(clock, 59_999)).toBeNull();
    expect(flaggedSide(clock, 60_000)).toBe('b');
    clock = pauseClock(startClock(createClock(1, 0), 'w', 0), 30_000);
    expect(clock.running).toBeNull();
    expect(clock.white).toBe(30_000);
  });

  it('formats times', () => {
    expect(formatClock(180_000)).toBe('3:00');
    expect(formatClock(65_400)).toBe('1:05');
    expect(formatClock(9_450)).toBe('0:09.4');
    expect(formatClock(3_600_000)).toBe('1:00:00');
    expect(formatClock(-5)).toBe('0:00.0');
  });
});

describe('game over', () => {
  it("detects checkmate (Fool's mate) and who won", () => {
    const chess = new Chess();
    for (const m of ['f3', 'e5', 'g4', 'Qh4#']) chess.move(m);
    const over = detectGameOver(chess);
    expect(over).toEqual({ result: '0-1', termination: 'checkmate' });
    expect(describeOutcome(over!, 'b').title).toBe('You won!');
    expect(describeOutcome(over!, 'w').title).toBe('You lost');
  });

  it('detects stalemate', () => {
    const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(detectGameOver(chess)).toEqual({ result: '1/2-1/2', termination: 'stalemate' });
  });

  it('returns null while the game is going', () => {
    expect(detectGameOver(new Chess())).toBeNull();
  });

  it('makes a timeout a draw when the opponent cannot mate', () => {
    // White has K+N only; Black runs out of time -> draw.
    const chess = new Chess('8/8/4k3/8/8/3NK3/7p/8 w - - 0 1');
    expect(hasMatingMaterial(chess, 'w')).toBe(false);
    expect(timeoutResult(chess, 'b')).toEqual({ result: '1/2-1/2', termination: 'timeout' });
    // Black still has a pawn, so White flagging is a loss.
    expect(timeoutResult(chess, 'w')).toEqual({ result: '0-1', termination: 'timeout' });
  });
});

describe('material', () => {
  it('counts captures and the balance', () => {
    const chess = new Chess();
    for (const m of ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qxa2']) chess.move(m);
    const summary = materialFromFen(chess.fen());
    expect(summary.capturedByWhite).toEqual(['p']);
    expect(summary.capturedByBlack).toEqual(['p', 'p']);
    expect(summary.balance).toBe(-1);
  });
});
