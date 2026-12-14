/**
 * Browser storage for the GitHub Pages build and for guests: game history,
 * a display name, and puzzle progress. Falls back to memory if storage is blocked.
 */
import { DEFAULT_GLICKO } from '../../../shared/glicko2.js';
import type { Result, Termination } from '../../../shared/status.js';
import type { PuzzleProfile } from './api';

export type LocalGame = {
  id: string;
  playerColor: 'white' | 'black';
  engineLevel: number;
  result: Result;
  termination: Termination;
  timeControl: string;
  /** Move text only. */
  moves: string;
  finalFen: string;
  plyCount: number;
  endedAt: string;
};
export type LocalProfile = { username: string; createdAt: string };

const KEYS = { games: 'knightly.games', profile: 'knightly.profile', puzzles: 'knightly.puzzles' };
const MAX_GAMES = 500;
const memory = new Map<string, string>();

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key) ?? memory.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    const raw = memory.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  }
}

function write(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    localStorage.setItem(key, raw);
  } catch {
    // storage full or blocked: kept in memory for this visit
  }
}

export function localProfile(): LocalProfile {
  const p = read<LocalProfile | null>(KEYS.profile, null);
  if (p) return p;
  const fresh = { username: 'You', createdAt: new Date().toISOString() };
  write(KEYS.profile, fresh);
  return fresh;
}

export function setLocalUsername(username: string): LocalProfile {
  const next = { ...localProfile(), username };
  write(KEYS.profile, next);
  return next;
}

/** Newest first. */
export function localGames(): LocalGame[] {
  return read<LocalGame[]>(KEYS.games, []);
}

export function addLocalGame(game: LocalGame) {
  write(KEYS.games, [game, ...localGames()].slice(0, MAX_GAMES));
}

export function localPuzzleProfile(): PuzzleProfile {
  return read<PuzzleProfile>(KEYS.puzzles, { ...DEFAULT_GLICKO, solved: [], attempted: [] });
}

export function setLocalPuzzleProfile(profile: PuzzleProfile) {
  write(KEYS.puzzles, profile);
}
