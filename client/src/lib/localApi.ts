/**
 * The GitHub Pages build's stand-in for the HTTP API: everything stays in this
 * browser. Games against the computer are replayed before saving, as the server does.
 */
import { Chess } from 'chess.js';
import { checkSolution, puzzleById, ratePuzzle } from '../../../shared/puzzles.js';
import type { Api, GameDetail, GameSummary, PublicUser, SelfUser } from './api';
import { addLocalGame, localGames, localProfile, localPuzzleProfile, setLocalPuzzleProfile, setLocalUsername, type LocalGame } from './localStore';

const USER_ID = 'local';

function publicUser(): PublicUser {
  const p = localProfile();
  return { id: USER_ID, username: p.username, rating: 1500, provisional: true, createdAt: p.createdAt };
}

function selfUser(): SelfUser {
  return { ...publicUser(), email: null, hasPassword: false, googleLinked: false };
}

function summary(g: LocalGame): GameSummary {
  const me = { username: localProfile().username };
  return {
    id: g.id,
    white: g.playerColor === 'white' ? me : null,
    black: g.playerColor === 'black' ? me : null,
    engineLevel: g.engineLevel,
    result: g.result,
    termination: g.termination,
    timeControl: g.timeControl,
    plyCount: g.plyCount,
    endedAt: g.endedAt,
  };
}

const unavailable = () => Promise.reject(new Error('Accounts are only in the full version.'));

export const localApi: Api = {
  me: async () => ({ user: selfUser() }),
  providers: async () => ({ google: false }),
  signup: unavailable,
  login: unavailable,
  logout: async () => ({ ok: true as const }),
  async updateMe({ username }) {
    const name = username.trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(name)) throw new Error('Name must be 3-20 characters: letters, numbers, _ or -.');
    setLocalUsername(name);
    return { user: selfUser() };
  },

  async getUser() {
    const games = localGames();
    const stats = { games: games.length, wins: 0, losses: 0, draws: 0 };
    for (const g of games) {
      if (g.result === '1/2-1/2') stats.draws += 1;
      else if ((g.result === '1-0') === (g.playerColor === 'white')) stats.wins += 1;
      else stats.losses += 1;
    }
    return { user: publicUser(), stats };
  },

  async getUserGames(_username, offset = 0, limit = 20) {
    const games = localGames();
    return { games: games.slice(offset, offset + limit).map(summary), hasMore: games.length > offset + limit };
  },

  async getGame(id) {
    const g = localGames().find((x) => x.id === id);
    if (!g) throw new Error('Game not found in this browser.');
    const chess = new Chess();
    chess.loadPgn(g.moves);
    const engine = `Stockfish (Level ${g.engineLevel})`;
    const me = localProfile().username;
    chess.setHeader('Event', 'Casual game vs computer');
    chess.setHeader('Date', g.endedAt.slice(0, 10).replace(/-/g, '.'));
    chess.setHeader('White', g.playerColor === 'white' ? me : engine);
    chess.setHeader('Black', g.playerColor === 'black' ? me : engine);
    chess.setHeader('Result', g.result);
    chess.setHeader('Termination', g.termination);
    const game: GameDetail = { ...summary(g), pgn: chess.pgn(), finalFen: g.finalFen };
    return { game };
  },

  async saveGame(input) {
    const parsed = new Chess();
    parsed.loadPgn(input.pgn);
    const chess = new Chess();
    for (const move of parsed.history()) chess.move(move);
    if (chess.history().length < 2) throw new Error("Games with fewer than two moves aren't saved.");
    const id = crypto.randomUUID();
    addLocalGame({
      id,
      playerColor: input.playerColor,
      engineLevel: input.engineLevel,
      result: input.result,
      termination: input.termination,
      timeControl: input.timeControl,
      moves: chess.pgn(),
      finalFen: chess.fen(),
      plyCount: chess.history().length,
      endedAt: new Date().toISOString(),
    });
    return { id };
  },

  puzzleProfile: async () => ({ profile: localPuzzleProfile() }),

  async recordPuzzle({ puzzleId, moves }) {
    const puzzle = puzzleById(puzzleId);
    if (!puzzle) throw new Error('Puzzle not found.');
    const solved = checkSolution(puzzle, moves);
    const before = localPuzzleProfile();
    if (before.attempted.includes(puzzleId)) return { solved, change: 0, counted: false, profile: before };
    const next = ratePuzzle(before, puzzle, solved);
    const profile = {
      ...next,
      solved: solved ? [...before.solved, puzzleId] : before.solved,
      attempted: [...before.attempted, puzzleId],
    };
    setLocalPuzzleProfile(profile);
    return { solved, change: Math.round(next.rating) - Math.round(before.rating), counted: true, profile };
  },
};
