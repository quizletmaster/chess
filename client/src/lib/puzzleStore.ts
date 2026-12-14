/**
 * Puzzle rating and history: on the server (or in the artifact's database) when
 * signed in, otherwise in this browser so guests still get a rating.
 */
import { checkSolution, puzzleById, ratePuzzle } from '../../../shared/puzzles.js';
import { api, type PuzzleAttemptResult, type PuzzleProfile } from './api';
import { localPuzzleProfile as readLocal, setLocalPuzzleProfile as writeLocal } from './localStore';

export async function loadPuzzleProfile(signedIn: boolean): Promise<PuzzleProfile> {
  if (!signedIn) return readLocal();
  return (await api.puzzleProfile()).profile;
}

export async function recordPuzzleAttempt(signedIn: boolean, puzzleId: string, moves: string[]): Promise<PuzzleAttemptResult> {
  if (signedIn) return api.recordPuzzle({ puzzleId, moves });
  const puzzle = puzzleById(puzzleId)!;
  const solved = checkSolution(puzzle, moves);
  const before = readLocal();
  if (before.attempted.includes(puzzleId)) return { solved, change: 0, counted: false, profile: before };
  const next = ratePuzzle(before, puzzle, solved);
  const profile = {
    ...next,
    solved: solved ? [...before.solved, puzzleId] : before.solved,
    attempted: [...before.attempted, puzzleId],
  };
  writeLocal(profile);
  return { solved, change: Math.round(next.rating) - Math.round(before.rating), counted: true, profile };
}
