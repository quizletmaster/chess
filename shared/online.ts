/**
 * Online games as plain data + pure functions. The Node server runs these as
 * the referee; the artifact build runs them inside a short lock on the shared
 * game document. Times are epoch milliseconds.
 */
import { Chess } from 'chess.js';
import { createClock, flaggedSide, pauseClock, pressClock, remaining, startClock, type ClockState, type Side } from './clock.js';
import { DEFAULT_GLICKO, rateGame, type Glicko } from './glicko2.js';
import { detectGameOver, timeoutResult, type Result, type Termination } from './status.js';

export type OnlinePlayer = { id: string; name: string; glicko: Glicko };

export type OnlineStatus = 'active' | 'over' | 'aborted';

export type OnlineGame = {
  id: string;
  white: OnlinePlayer;
  black: OnlinePlayer;
  /** Moves in UCI. */
  moves: string[];
  /** e.g. "5+0" */
  timeControl: string;
  rated: boolean;
  clock: ClockState;
  status: OnlineStatus;
  result: Result | null;
  termination: Termination | null;
  /** Side offering a draw, if any. */
  drawOffer: Side | null;
  /** Rating changes once a rated game ends. */
  ratingDiff: { white: number; black: number } | null;
  createdAt: number;
  endedAt: number | null;
  /** Bumped on every change, so stale writes can be detected. */
  version: number;
};

export const ONLINE_TIME_CONTROLS = ['1+0', '3+2', '5+0', '10+0', '15+10'] as const;

export class OnlineError extends Error {}

export function parseTimeControl(tc: string) {
  const [minutes, increment] = tc.split('+').map(Number);
  if (!Number.isFinite(minutes) || !Number.isFinite(increment) || minutes <= 0) throw new OnlineError('Bad time control');
  return { minutes, increment };
}

export function newOnlineGame(args: {
  id: string;
  white: OnlinePlayer;
  black: OnlinePlayer;
  timeControl: string;
  rated: boolean;
  now: number;
}): OnlineGame {
  const { minutes, increment } = parseTimeControl(args.timeControl);
  return {
    id: args.id,
    white: args.white,
    black: args.black,
    moves: [],
    timeControl: args.timeControl,
    rated: args.rated,
    clock: createClock(minutes, increment),
    status: 'active',
    result: null,
    termination: null,
    drawOffer: null,
    ratingDiff: null,
    createdAt: args.now,
    endedAt: null,
    version: 0,
  };
}

export function colorOf(game: OnlineGame, userId: string): Side | null {
  if (game.white.id === userId) return 'w';
  if (game.black.id === userId) return 'b';
  return null;
}

/** Rebuilds the position from the move list. */
export function replay(game: OnlineGame): Chess {
  const chess = new Chess();
  for (const uci of game.moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess;
}

function finish(game: OnlineGame, result: Result | null, termination: Termination | null, now: number, status: OnlineStatus = 'over'): OnlineGame {
  const clock = pauseClock(game.clock, now);
  let ratingDiff: OnlineGame['ratingDiff'] = null;
  if (status === 'over' && game.rated && result) {
    const next = rateGame(game.white.glicko, game.black.glicko, result);
    ratingDiff = {
      white: Math.round(next.white.rating) - Math.round(game.white.glicko.rating),
      black: Math.round(next.black.rating) - Math.round(game.black.glicko.rating),
    };
  }
  return { ...game, clock, status, result, termination, drawOffer: null, ratingDiff, endedAt: now, version: game.version + 1 };
}

function requireActive(game: OnlineGame) {
  if (game.status !== 'active') throw new OnlineError('The game is over.');
}

/** Plays `uci` for `side`. Throws OnlineError if it isn't legal right now. */
export function applyMove(game: OnlineGame, side: Side, uci: string, now: number): OnlineGame {
  requireActive(game);
  const flagged = flaggedSide(game.clock, now);
  if (flagged) return finish(game, timeoutResult(replay(game), flagged).result, 'timeout', now);
  const chess = replay(game);
  if (chess.turn() !== side) throw new OnlineError("It isn't your turn.");
  try {
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    throw new OnlineError('Illegal move.');
  }
  const moves = [...game.moves, uci];
  // White's first move doesn't use time; Black's clock starts after it.
  const clock = moves.length === 1 ? startClock(game.clock, 'b', now) : pressClock(game.clock, now);
  // A move declines the opponent's draw offer, and withdraws none of yours.
  const drawOffer = game.drawOffer && game.drawOffer !== side ? null : game.drawOffer;
  const next: OnlineGame = { ...game, moves, clock, drawOffer, version: game.version + 1 };
  const over = detectGameOver(chess);
  return over ? finish(next, over.result, over.termination, now) : next;
}

/** Ends the game if the side to move has run out of time. Returns null if nothing changed. */
export function checkFlag(game: OnlineGame, now: number): OnlineGame | null {
  if (game.status !== 'active') return null;
  const flagged = flaggedSide(game.clock, now);
  if (!flagged) return null;
  return finish(game, timeoutResult(replay(game), flagged).result, 'timeout', now);
}

export function resign(game: OnlineGame, side: Side, now: number): OnlineGame {
  requireActive(game);
  if (game.moves.length < 2) return abort(game, side, now);
  return finish(game, side === 'w' ? '0-1' : '1-0', 'resignation', now);
}

/** Either player may abort before both have moved. */
export function abort(game: OnlineGame, _side: Side, now: number): OnlineGame {
  requireActive(game);
  if (game.moves.length >= 2) throw new OnlineError('Too late to abort.');
  return finish(game, null, null, now, 'aborted');
}

export function offerDraw(game: OnlineGame, side: Side): OnlineGame {
  requireActive(game);
  if (game.drawOffer === side) return game;
  if (game.drawOffer && game.drawOffer !== side) throw new OnlineError('Accept or decline the offer instead.');
  return { ...game, drawOffer: side, version: game.version + 1 };
}

export function answerDraw(game: OnlineGame, side: Side, accept: boolean, now: number): OnlineGame {
  requireActive(game);
  if (!game.drawOffer || game.drawOffer === side) throw new OnlineError('There is no draw offer to answer.');
  if (accept) return finish(game, '1/2-1/2', 'agreement', now);
  return { ...game, drawOffer: null, version: game.version + 1 };
}

/** Remaining time for both sides at `now`. */
export function clocksAt(game: OnlineGame, now: number) {
  return { white: remaining(game.clock, 'w', now), black: remaining(game.clock, 'b', now) };
}

/** A player's rating after `game`, from that player's side. */
export function ratingAfter(game: OnlineGame, side: Side): Glicko {
  const player = side === 'w' ? game.white : game.black;
  if (!game.rated || !game.result || game.status !== 'over') return player.glicko;
  const next = rateGame(game.white.glicko, game.black.glicko, game.result);
  return side === 'w' ? next.white : next.black;
}

export const NEW_PLAYER = DEFAULT_GLICKO;
