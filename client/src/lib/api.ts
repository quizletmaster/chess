import { IS_ARTIFACT, IS_PAGES } from '../config';
import type { Result, Termination } from '../../../shared/status.js';
import { artifactApi } from './artifactApi';
import { localApi } from './localApi';

export type PublicUser = {
  id: string;
  username: string;
  rating: number;
  provisional?: boolean;
  puzzleRating?: number;
  createdAt: string;
};
export type PuzzleProfile = { rating: number; rd: number; vol: number; solved: string[]; attempted: string[] };
export type PuzzleAttemptResult = { solved: boolean; change: number; counted: boolean; profile: PuzzleProfile };
export type SelfUser = PublicUser & { email: string | null; hasPassword: boolean; googleLinked: boolean };
export type Stats = { games: number; wins: number; losses: number; draws: number };

export type GameSummary = {
  id: string;
  white: { username: string } | null;
  black: { username: string } | null;
  engineLevel: number | null;
  result: Result;
  termination: Termination;
  timeControl: string;
  plyCount: number;
  endedAt: string;
};
export type GameDetail = GameSummary & { pgn: string; finalFen: string };

export type SaveGameInput = {
  pgn: string;
  playerColor: 'white' | 'black';
  engineLevel: number;
  result: Result;
  termination: Termination;
  timeControl: string;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`);
  return data as T;
}

const httpApi = {
  me: () => request<{ user: SelfUser | null }>('GET', '/auth/me'),
  providers: () => request<{ google: boolean }>('GET', '/auth/providers'),
  signup: (input: { username: string; email: string; password: string }) =>
    request<{ user: SelfUser }>('POST', '/auth/signup', input),
  login: (input: { login: string; password: string }) => request<{ user: SelfUser }>('POST', '/auth/login', input),
  logout: () => request<{ ok: true }>('POST', '/auth/logout'),
  updateMe: (input: { username: string }) => request<{ user: SelfUser }>('PATCH', '/users/me', input),
  getUser: (username: string) =>
    request<{ user: PublicUser; stats: Stats }>('GET', `/users/${encodeURIComponent(username)}`),
  getUserGames: (username: string, offset = 0, limit = 20) =>
    request<{ games: GameSummary[]; hasMore: boolean }>(
      'GET',
      `/users/${encodeURIComponent(username)}/games?limit=${limit}&offset=${offset}`,
    ),
  getGame: (id: string) => request<{ game: GameDetail }>('GET', `/games/${encodeURIComponent(id)}`),
  saveGame: (input: SaveGameInput) => request<{ id: string }>('POST', '/games', input),
  puzzleProfile: () => request<{ profile: PuzzleProfile }>('GET', '/puzzles/me'),
  recordPuzzle: (input: { puzzleId: string; moves: string[] }) =>
    request<PuzzleAttemptResult>('POST', '/puzzles/attempts', input),
};

export type Api = typeof httpApi;

/**
 * The artifact build has no server, so it uses the artifact's own database instead;
 * the GitHub Pages build keeps everything in the browser.
 */
export const api: Api = IS_ARTIFACT ? artifactApi : IS_PAGES ? localApi : httpApi;
