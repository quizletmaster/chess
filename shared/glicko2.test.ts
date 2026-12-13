import { describe, expect, it } from 'vitest';
import { DEFAULT_GLICKO, formatRating, glickoUpdate, rateGame } from './glicko2.js';

describe('glicko-2', () => {
  it("matches the worked example in Glickman's paper", () => {
    const after = glickoUpdate({ rating: 1500, rd: 200, vol: 0.06 }, [
      { opponent: { rating: 1400, rd: 30, vol: 0.06 }, score: 1 },
      { opponent: { rating: 1550, rd: 100, vol: 0.06 }, score: 0 },
      { opponent: { rating: 1700, rd: 300, vol: 0.06 }, score: 0 },
    ]);
    expect(after.rating).toBeCloseTo(1464.06, 1);
    expect(after.rd).toBeCloseTo(151.52, 1);
    expect(after.vol).toBeCloseTo(0.05999, 4);
  });

  it('moves winners up and losers down by the same amount between equal players', () => {
    const { white, black } = rateGame(DEFAULT_GLICKO, DEFAULT_GLICKO, '1-0');
    expect(white.rating).toBeGreaterThan(1500);
    expect(black.rating).toBeLessThan(1500);
    expect(white.rating - 1500).toBeCloseTo(1500 - black.rating, 6);
    expect(white.rd).toBeLessThan(350);
  });

  it('barely moves on an expected result between established players', () => {
    const strong = { rating: 2000, rd: 50, vol: 0.06 };
    const weak = { rating: 1400, rd: 50, vol: 0.06 };
    const { white } = rateGame(strong, weak, '1-0');
    expect(white.rating - 2000).toBeLessThan(2);
  });

  it('marks new players as provisional', () => {
    expect(formatRating(DEFAULT_GLICKO)).toBe('1500?');
    expect(formatRating({ rating: 1612.4, rd: 60 })).toBe('1612');
  });
});
