/** Lobby and challenge types shared by the server and both client transports. */
import type { OnlineGame } from './online.js';

export type ColorChoice = 'white' | 'black' | 'random';

export type Challenge = {
  id: string;
  by: { id: string; name: string; rating: number; provisional: boolean };
  /** A specific opponent, or null for anyone. */
  to: string | null;
  timeControl: string;
  color: ColorChoice;
  rated: boolean;
  status: 'open' | 'accepted' | 'declined' | 'cancelled';
  gameId: string | null;
  createdAt: number;
};

export type OnlinePerson = {
  id: string;
  name: string;
  rating: number;
  provisional: boolean;
  status: 'idle' | 'seeking' | 'playing';
};

export type LobbyState = {
  online: OnlinePerson[];
  /** Open challenges anyone may accept, plus ones addressed to you. */
  challenges: Challenge[];
};

/** What the server sends with a game: the state and its clock reading time. */
export type GameUpdate = { game: OnlineGame; serverNow: number };

/** Picks colors for a new game from the challenger's choice. */
export function assignColors(challengerId: string, opponentId: string, choice: ColorChoice, random = Math.random) {
  const challengerWhite = choice === 'white' || (choice === 'random' && random() < 0.5);
  return challengerWhite ? { whiteId: challengerId, blackId: opponentId } : { whiteId: opponentId, blackId: challengerId };
}

/** How far apart two ratings may be to pair, widening the longer someone waits. */
export function pairingRange(waitedMs: number) {
  return Math.min(800, 150 + Math.floor(waitedMs / 5000) * 50);
}
