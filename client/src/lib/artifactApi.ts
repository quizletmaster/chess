/**
 * The artifact build's stand-in for the HTTP API. The viewer's Claude account
 * is their account, and finished games are kept in the artifact's database
 * under the viewer's private `data/users/<id>/` folder.
 */
import { Chess } from 'chess.js';
import type { Api, GameDetail, GameSummary, PuzzleProfile, SaveGameInput, SelfUser, Stats } from './api';
import { checkSolution, puzzleById, ratePuzzle } from '../../../shared/puzzles.js';
import { DEFAULT_GLICKO, isProvisional } from '../../../shared/glicko2.js';
import { claudeUse, withTimeout, type ClaudeDb, type ClaudeUser, type CollectionRef } from './claude';

type StoredGame = {
  playerColor: 'white' | 'black';
  /** Set for games against the computer. */
  engineLevel: number | null;
  /** Set for online games: the other player's id (names are looked up, never stored). */
  opponentId?: string;
  rated?: boolean;
  ratingDiff?: number | null;
  result: GameSummary['result'];
  termination: GameSummary['termination'];
  timeControl: string;
  /** Move text only; headers are added when the game is read. */
  moves: string;
  finalFen: string;
  plyCount: number;
  endedAt: string;
};

type Context = { db: ClaudeDb | null; uid: string | null; name: string };

let contextPromise: Promise<Context> | null = null;
function context(): Promise<Context> {
  contextPromise ??= (async () => {
    const [db, user] = await Promise.all([claudeUse<ClaudeDb>('db'), claudeUse<ClaudeUser>('user')]);
    let uid: string | null = null;
    let name = 'You';
    if (user) {
      uid = await user.id().catch(() => null);
      const me = await user.me().catch(() => null);
      if (me?.name) name = me.name;
    }
    return { db, uid, name };
  })();
  return contextPromise;
}

function gamesOf(ctx: Context): CollectionRef {
  if (!ctx.db || !ctx.uid) throw new Error('Sign in to Claude to keep your games.');
  return ctx.db.collection(`data/users/${ctx.uid}/chess/games`);
}

function toSummary(id: string, g: StoredGame, name: string, opponentName?: string): GameSummary {
  const opponent = g.opponentId ? { username: opponentName || 'Opponent' } : null;
  return {
    id,
    white: g.playerColor === 'white' ? { username: name } : opponent,
    black: g.playerColor === 'black' ? { username: name } : opponent,
    engineLevel: g.engineLevel,
    result: g.result,
    termination: g.termination,
    timeControl: g.timeControl,
    plyCount: g.plyCount,
    endedAt: g.endedAt,
  };
}

let cache: GameSummary[] | null = null;

/** Called when an online game is added to the history from elsewhere. */
export function invalidateGamesCache() {
  cache = null;
}

async function opponentNames(ids: string[]): Promise<Record<string, { name?: string }>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const user = await claudeUse<ClaudeUser>('user');
  return (await user?.profiles(unique).catch(() => ({}))) ?? {};
}

async function ratingDoc(ctx: Context) {
  if (!ctx.db || !ctx.uid) return null;
  const snap = await ctx.db.doc(`ratings/${ctx.uid}`).get().catch(() => null);
  return snap?.exists ? (snap.data() as { rating: number; rd: number }) : null;
}

async function allGames(): Promise<GameSummary[]> {
  if (cache) return cache;
  const ctx = await context();
  if (!ctx.db || !ctx.uid) return [];
  const snap = await withTimeout(
    gamesOf(ctx).orderBy('endedAt', 'desc').limit(1000).get(),
    10_000,
    "Your saved games can't be reached right now.",
  );
  const docs = snap.docs.filter((d) => d.exists).map((d) => ({ id: d.id, g: d.data() as StoredGame }));
  const names = await opponentNames(docs.map((d) => d.g.opponentId ?? ''));
  const games = docs.map(({ id, g }) => toSummary(id, g, ctx.name, g.opponentId ? names[g.opponentId]?.name : undefined));
  if (!snap.metadata.fromCache) cache = games;
  return games;
}

function statsOf(games: GameSummary[]): Stats {
  const stats = { games: games.length, wins: 0, losses: 0, draws: 0 };
  for (const g of games) {
    if (g.result === '1/2-1/2') stats.draws += 1;
    else if ((g.result === '1-0') === (g.white !== null)) stats.wins += 1;
    else stats.losses += 1;
  }
  return stats;
}

const unavailable = () => Promise.reject(new Error('Not available in this version.'));

/** The viewer's own settings document: data/users/<id>/chess (puzzle rating and history). */
function profileDoc(ctx: Context) {
  if (!ctx.db || !ctx.uid) throw new Error('Sign in to Claude to keep your puzzle rating.');
  return ctx.db.doc(`data/users/${ctx.uid}/chess`);
}

function toPuzzleProfile(data: Record<string, unknown> | undefined): PuzzleProfile {
  const p = (data?.puzzle as { rating: number; rd: number; vol: number } | undefined) ?? DEFAULT_GLICKO;
  return {
    rating: p.rating,
    rd: p.rd,
    vol: p.vol,
    solved: (data?.puzzleSolved as string[] | undefined) ?? [],
    attempted: (data?.puzzleAttempted as string[] | undefined) ?? [],
  };
}

// Writes to the profile document go one at a time.
let profileWrites: Promise<unknown> = Promise.resolve();

export const artifactApi: Api = {
  async me() {
    const ctx = await context();
    if (!ctx.uid) return { user: null };
    const r = await ratingDoc(ctx);
    const user: SelfUser = {
      id: ctx.uid,
      username: ctx.name,
      rating: Math.round(r?.rating ?? 1500),
      provisional: isProvisional(r?.rd ?? 350),
      createdAt: '',
      email: null,
      hasPassword: false,
      googleLinked: false,
    };
    return { user };
  },
  providers: async () => ({ google: false }),
  signup: unavailable,
  login: unavailable,
  logout: async () => ({ ok: true as const }),
  updateMe: unavailable,

  async getUser() {
    const ctx = await context();
    if (!ctx.uid) throw new Error('Sign in to Claude to see your games.');
    const games = await allGames();
    const r = await ratingDoc(ctx);
    return {
      user: {
        id: ctx.uid,
        username: ctx.name,
        rating: Math.round(r?.rating ?? 1500),
        provisional: isProvisional(r?.rd ?? 350),
        createdAt: '',
      },
      stats: statsOf(games),
    };
  },

  async getUserGames(_username, offset = 0, limit = 20) {
    const games = await allGames();
    return { games: games.slice(offset, offset + limit), hasMore: games.length > offset + limit };
  },

  async getGame(id) {
    const ctx = await context();
    const snap = await withTimeout(gamesOf(ctx).doc(id).get(), 10_000, "This game can't be reached right now.");
    if (!snap.exists) throw new Error('Game not found.');
    const g = snap.data() as StoredGame;
    const chess = new Chess();
    chess.loadPgn(g.moves);
    const oppName = g.opponentId ? ((await opponentNames([g.opponentId]))[g.opponentId]?.name ?? 'Opponent') : undefined;
    const engine = oppName ?? `Stockfish (Level ${g.engineLevel})`;
    chess.setHeader('Event', g.opponentId ? (g.rated ? 'Rated online game' : 'Casual online game') : 'Casual game vs computer');
    chess.setHeader('Date', g.endedAt.slice(0, 10).replace(/-/g, '.'));
    chess.setHeader('White', g.playerColor === 'white' ? ctx.name : engine);
    chess.setHeader('Black', g.playerColor === 'black' ? ctx.name : engine);
    chess.setHeader('Result', g.result);
    chess.setHeader('Termination', g.termination);
    const detail: GameDetail = { ...toSummary(snap.id, g, ctx.name, oppName), pgn: chess.pgn(), finalFen: g.finalFen };
    return { game: detail };
  },

  async puzzleProfile() {
    const ctx = await context();
    const snap = await withTimeout(profileDoc(ctx).get(), 10_000, "Your puzzle rating can't be reached right now.");
    return { profile: toPuzzleProfile(snap.exists ? snap.data() : {}) };
  },

  recordPuzzle({ puzzleId, moves }) {
    const run = async () => {
      const ctx = await context();
      const puzzle = puzzleById(puzzleId);
      if (!puzzle) throw new Error('Puzzle not found.');
      const solved = checkSolution(puzzle, moves);
      const doc = profileDoc(ctx);
      const snap = await doc.get();
      const data = { ...(snap.exists ? snap.data() : {}) };
      const before = toPuzzleProfile(data);
      if (before.attempted.includes(puzzleId)) return { solved, change: 0, counted: false, profile: before };
      const next = ratePuzzle(before, puzzle, solved);
      const profile: PuzzleProfile = {
        ...next,
        solved: solved ? [...before.solved, puzzleId] : before.solved,
        attempted: [...before.attempted, puzzleId],
      };
      await doc.set({
        ...data,
        puzzle: { rating: next.rating, rd: next.rd, vol: next.vol },
        puzzleSolved: profile.solved,
        puzzleAttempted: profile.attempted,
      });
      return { solved, change: Math.round(next.rating) - Math.round(before.rating), counted: true, profile };
    };
    const result = profileWrites.then(run, run);
    profileWrites = result.catch(() => {});
    return result;
  },

  async saveGame(input: SaveGameInput) {
    const ctx = await context();
    const games = gamesOf(ctx);
    // Replay the moves so only legal games are stored.
    const parsed = new Chess();
    parsed.loadPgn(input.pgn);
    const chess = new Chess();
    for (const move of parsed.history()) chess.move(move);
    if (chess.history().length < 2) throw new Error("Games with fewer than two moves aren't saved.");

    const doc = games.doc(crypto.randomUUID());
    const body: StoredGame = {
      playerColor: input.playerColor,
      engineLevel: input.engineLevel,
      result: input.result,
      termination: input.termination,
      timeControl: input.timeControl,
      moves: chess.pgn(),
      finalFen: chess.fen(),
      plyCount: chess.history().length,
      endedAt: new Date().toISOString(),
    };
    try {
      await doc.set(body);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'quota_exceeded') throw new Error('Your game history is full.');
      if (code === 'invalid_argument') throw new Error("Your access to this page doesn't allow saving games.");
      throw new Error('The game could not be saved. Try again later.');
    }
    cache = null;
    return { id: doc.id };
  },
};
