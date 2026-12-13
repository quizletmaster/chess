import { describe, expect, it } from 'vitest';
import { classify, formatScore, moveAccuracy, reviewGame, winPercent } from './review.js';

describe('review', () => {
  it('turns scores into winning chances', () => {
    expect(winPercent({ cp: 0, mate: null })).toBe(50);
    expect(winPercent({ cp: 300, mate: null })).toBeGreaterThan(70);
    expect(winPercent({ cp: -300, mate: null })).toBeLessThan(30);
    expect(winPercent({ cp: null, mate: 2 })).toBe(100);
    expect(winPercent({ cp: null, mate: -1 })).toBe(0);
  });

  it('formats scores', () => {
    expect(formatScore({ cp: 134, mate: null })).toBe('+1.3');
    expect(formatScore({ cp: -40, mate: null })).toBe('-0.4');
    expect(formatScore({ cp: null, mate: 3 })).toBe('M3');
    expect(formatScore({ cp: null, mate: -2 })).toBe('-M2');
  });

  it('classifies by lost winning chances', () => {
    expect(classify(5)).toBeNull();
    expect(classify(12)).toBe('inaccuracy');
    expect(classify(25)).toBe('mistake');
    expect(classify(45)).toBe('blunder');
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(40)).toBeLessThan(25);
  });

  it('marks the move that threw the game away', () => {
    // White is fine, then Black hangs the queen with move 2.
    const scores = [
      { cp: 20, mate: null },
      { cp: 30, mate: null },
      { cp: 900, mate: null },
    ];
    const review = reviewGame(scores, ['e2e4', 'd8h4'], ['e2e4', 'e7e5']);
    expect(review.marks).toEqual([null, 'blunder']);
    expect(review.counts.b.blunder).toBe(1);
    expect(review.accuracy.w).toBeGreaterThan(review.accuracy.b);
  });
});
