export type EngineLevel = {
  level: number;
  name: string;
  /** Rough playing strength, shown to players. */
  approxRating: string;
  /** Stockfish "Skill Level" option, 0-20. */
  skill: number;
  /** Maximum search depth. */
  depth: number;
  /** Maximum thinking time per move. */
  movetimeMs: number;
  /** Chance of playing a random legal move instead, so low levels make human-like blunders. */
  randomMoveChance: number;
};

export const ENGINE_LEVELS: EngineLevel[] = [
  { level: 1, name: 'Beginner', approxRating: '~400', skill: 0, depth: 1, movetimeMs: 100, randomMoveChance: 0.45 },
  { level: 2, name: 'Novice', approxRating: '~700', skill: 2, depth: 2, movetimeMs: 150, randomMoveChance: 0.25 },
  { level: 3, name: 'Casual', approxRating: '~1000', skill: 5, depth: 3, movetimeMs: 200, randomMoveChance: 0.12 },
  { level: 4, name: 'Intermediate', approxRating: '~1300', skill: 8, depth: 5, movetimeMs: 300, randomMoveChance: 0.05 },
  { level: 5, name: 'Club player', approxRating: '~1600', skill: 11, depth: 8, movetimeMs: 500, randomMoveChance: 0 },
  { level: 6, name: 'Advanced', approxRating: '~1900', skill: 14, depth: 11, movetimeMs: 800, randomMoveChance: 0 },
  { level: 7, name: 'Expert', approxRating: '~2200', skill: 17, depth: 14, movetimeMs: 1000, randomMoveChance: 0 },
  { level: 8, name: 'Master', approxRating: '2500+', skill: 20, depth: 18, movetimeMs: 1500, randomMoveChance: 0 },
];

export function getLevel(level: number): EngineLevel {
  return ENGINE_LEVELS.find((l) => l.level === level) ?? ENGINE_LEVELS[2];
}
