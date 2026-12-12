import { Chess } from 'chess.js';
import { alias } from 'drizzle-orm/pg-core';
import { desc, eq, or, sql } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { games, users } from '../db/schema.js';

export const RESULTS = ['1-0', '0-1', '1/2-1/2'] as const;
export const TERMINATIONS = [
  'checkmate',
  'resignation',
  'timeout',
  'stalemate',
  'repetition',
  'insufficient',
  'fifty-move',
  'agreement',
] as const;
export type Result = (typeof RESULTS)[number];
export type Termination = (typeof TERMINATIONS)[number];

export type SubmittedGame = {
  pgn: string;
  result: Result;
  termination: Termination;
};

export class InvalidGameError extends Error {}

/**
 * Replays the submitted moves with chess.js so we never store illegal games,
 * and checks the claimed result matches the final position.
 * Returns a clean Chess instance (headers stripped) holding the moves.
 */
export function verifyGame({ pgn, result, termination }: SubmittedGame): Chess {
  const parsed = new Chess();
  try {
    parsed.loadPgn(pgn);
  } catch {
    throw new InvalidGameError('The game contains an illegal move or could not be read.');
  }

  // Replay from scratch so only the moves are kept (no client-supplied headers).
  const chess = new Chess();
  for (const move of parsed.history()) chess.move(move);

  if (chess.history().length < 2) {
    throw new InvalidGameError("Games with fewer than two moves aren't saved.");
  }

  const loserIfMated: Result = chess.turn() === 'w' ? '0-1' : '1-0';
  const isDraw = result === '1/2-1/2';
  const check = (ok: boolean, message: string) => {
    if (!ok) throw new InvalidGameError(message);
  };

  switch (termination) {
    case 'checkmate':
      check(chess.isCheckmate() && result === loserIfMated, 'The result does not match a checkmate on the board.');
      break;
    case 'stalemate':
      check(chess.isStalemate() && isDraw, 'The position is not stalemate.');
      break;
    case 'repetition':
      check(chess.isThreefoldRepetition() && isDraw, 'The position has not been repeated three times.');
      break;
    case 'insufficient':
      check(chess.isInsufficientMaterial() && isDraw, 'There is still enough material to mate.');
      break;
    case 'fifty-move':
      check(chess.isDrawByFiftyMoves() && isDraw, 'The fifty-move rule has not been reached.');
      break;
    case 'resignation':
      check(!chess.isGameOver() && !isDraw, 'A finished position cannot be resigned.');
      break;
    case 'timeout':
      // A flag is a loss, or a draw if the other side can't possibly mate.
      check(!chess.isGameOver(), 'A finished position cannot be lost on time.');
      break;
    case 'agreement':
      check(!chess.isGameOver() && isDraw, 'Only an unfinished game can be drawn by agreement.');
      break;
  }
  return chess;
}

export function engineName(level: number) {
  return `Stockfish (Level ${level})`;
}

const white = alias(users, 'white');
const black = alias(users, 'black');

const summaryColumns = {
  id: games.id,
  whiteUsername: white.username,
  blackUsername: black.username,
  engineLevel: games.engineLevel,
  result: games.result,
  termination: games.termination,
  timeControl: games.timeControl,
  plyCount: games.plyCount,
  endedAt: games.endedAt,
};

function summarize(row: {
  id: string;
  whiteUsername: string | null;
  blackUsername: string | null;
  engineLevel: number | null;
  result: string;
  termination: string;
  timeControl: string;
  plyCount: number;
  endedAt: Date;
}) {
  return {
    id: row.id,
    white: row.whiteUsername ? { username: row.whiteUsername } : null,
    black: row.blackUsername ? { username: row.blackUsername } : null,
    engineLevel: row.engineLevel,
    result: row.result,
    termination: row.termination,
    timeControl: row.timeControl,
    plyCount: row.plyCount,
    endedAt: row.endedAt.toISOString(),
  };
}

export async function listGamesForUser(db: DB, userId: string, limit: number, offset: number) {
  const rows = await db
    .select(summaryColumns)
    .from(games)
    .leftJoin(white, eq(games.whiteUserId, white.id))
    .leftJoin(black, eq(games.blackUserId, black.id))
    .where(or(eq(games.whiteUserId, userId), eq(games.blackUserId, userId)))
    .orderBy(desc(games.endedAt))
    .limit(limit)
    .offset(offset);
  return rows.map(summarize);
}

export async function getGame(db: DB, id: string) {
  const [row] = await db
    .select({ ...summaryColumns, pgn: games.pgn, finalFen: games.finalFen })
    .from(games)
    .leftJoin(white, eq(games.whiteUserId, white.id))
    .leftJoin(black, eq(games.blackUserId, black.id))
    .where(eq(games.id, id))
    .limit(1);
  if (!row) return null;
  return { ...summarize(row), pgn: row.pgn, finalFen: row.finalFen };
}

export async function getUserStats(db: DB, userId: string) {
  const won = sql`(${games.whiteUserId} = ${userId} and ${games.result} = '1-0') or (${games.blackUserId} = ${userId} and ${games.result} = '0-1')`;
  const lost = sql`(${games.whiteUserId} = ${userId} and ${games.result} = '0-1') or (${games.blackUserId} = ${userId} and ${games.result} = '1-0')`;
  const [stats] = await db
    .select({
      games: sql<number>`count(*)::int`,
      wins: sql<number>`(count(*) filter (where ${won}))::int`,
      losses: sql<number>`(count(*) filter (where ${lost}))::int`,
      draws: sql<number>`(count(*) filter (where ${games.result} = '1/2-1/2'))::int`,
    })
    .from(games)
    .where(or(eq(games.whiteUserId, userId), eq(games.blackUserId, userId)));
  return stats ?? { games: 0, wins: 0, losses: 0, draws: 0 };
}
