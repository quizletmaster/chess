/**
 * Browser storage for the GitHub Pages build (and guests elsewhere): local player
 * profiles, each with its own game history and puzzle progress. There are no
 * passwords: anyone using this browser can switch profiles. Falls back to memory
 * if storage is blocked.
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
export type LocalProfile = { id: string; username: string; createdAt: string };
type Registry = { current: string; profiles: LocalProfile[] };

const REGISTRY = 'knightly.profiles';
const gamesKey = (id: string) => `knightly.p.${id}.games`;
const puzzlesKey = (id: string) => `knightly.p.${id}.puzzles`;
// Keys used before profiles existed (one player per browser).
const OLD = { profile: 'knightly.profile', games: 'knightly.games', puzzles: 'knightly.puzzles' };
const MAX_GAMES = 500;
const MAX_PROFILES = 12;
const memory = new Map<string, string>();

function read<T>(key: string, fallback: T): T {
  let raw: string | null | undefined;
  try {
    raw = localStorage.getItem(key);
  } catch {
    raw = null;
  }
  raw ??= memory.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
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

function remove(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

function registry(): Registry {
  const saved = read<Registry | null>(REGISTRY, null);
  if (saved && saved.profiles.length > 0) {
    return saved.profiles.some((p) => p.id === saved.current) ? saved : { ...saved, current: saved.profiles[0].id };
  }
  // First visit, or data from before profiles: it becomes the first player.
  const old = read<{ username?: string; createdAt?: string } | null>(OLD.profile, null);
  const first: LocalProfile = {
    id: newId(),
    username: old?.username && old.username !== 'You' ? old.username : 'Player 1',
    createdAt: old?.createdAt ?? new Date().toISOString(),
  };
  const oldGames = read<LocalGame[] | null>(OLD.games, null);
  if (oldGames) write(gamesKey(first.id), oldGames);
  const oldPuzzles = read<PuzzleProfile | null>(OLD.puzzles, null);
  if (oldPuzzles) write(puzzlesKey(first.id), oldPuzzles);
  const fresh = { current: first.id, profiles: [first] };
  write(REGISTRY, fresh);
  Object.values(OLD).forEach(remove);
  return fresh;
}

// ---------------------------------------------------------------- profiles

export function listProfiles(): LocalProfile[] {
  return registry().profiles;
}

/** The player using the site right now. */
export function localProfile(): LocalProfile {
  const r = registry();
  return r.profiles.find((p) => p.id === r.current)!;
}

/** An error message for a name that can't be used, or null if it's fine. */
export function checkName(name: string, exceptId?: string): string | null {
  const n = name.trim();
  if (n.length < 1 || n.length > 20) return 'Use 1 to 20 characters.';
  if (!/^[\p{L}\p{N} _'-]+$/u.test(n)) return 'Use letters, numbers, spaces, _ or -.';
  if (listProfiles().some((p) => p.id !== exceptId && p.username.toLowerCase() === n.toLowerCase())) {
    return 'Someone on this device already has that name.';
  }
  return null;
}

export function createProfile(name: string): LocalProfile {
  const error = checkName(name);
  if (error) throw new Error(error);
  const r = registry();
  if (r.profiles.length >= MAX_PROFILES) throw new Error(`This device can hold up to ${MAX_PROFILES} players.`);
  const profile = { id: newId(), username: name.trim(), createdAt: new Date().toISOString() };
  write(REGISTRY, { current: profile.id, profiles: [...r.profiles, profile] });
  return profile;
}

export function switchProfile(id: string): LocalProfile {
  const r = registry();
  const profile = r.profiles.find((p) => p.id === id);
  if (!profile) throw new Error('That player is no longer on this device.');
  write(REGISTRY, { ...r, current: id });
  return profile;
}

export function setLocalUsername(username: string): LocalProfile {
  const r = registry();
  const error = checkName(username, r.current);
  if (error) throw new Error(error);
  const profiles = r.profiles.map((p) => (p.id === r.current ? { ...p, username: username.trim() } : p));
  write(REGISTRY, { ...r, profiles });
  return profiles.find((p) => p.id === r.current)!;
}

/** Deletes a player and their games and puzzle progress. */
export function removeProfile(id: string) {
  const r = registry();
  if (r.profiles.length <= 1) throw new Error('There has to be at least one player.');
  const profiles = r.profiles.filter((p) => p.id !== id);
  write(REGISTRY, { current: r.current === id ? profiles[0].id : r.current, profiles });
  remove(gamesKey(id));
  remove(puzzlesKey(id));
}

// ---------------------------------------------------------------- the current player's data

/** Newest first. Pass an id to read another player's games. */
export function localGames(profileId = localProfile().id): LocalGame[] {
  return read<LocalGame[]>(gamesKey(profileId), []);
}

export function addLocalGame(game: LocalGame) {
  const id = localProfile().id;
  write(gamesKey(id), [game, ...localGames(id)].slice(0, MAX_GAMES));
}

export function localPuzzleProfile(profileId = localProfile().id): PuzzleProfile {
  return read<PuzzleProfile>(puzzlesKey(profileId), { ...DEFAULT_GLICKO, solved: [], attempted: [] });
}

export function setLocalPuzzleProfile(profile: PuzzleProfile) {
  write(puzzlesKey(localProfile().id), profile);
}
