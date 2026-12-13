/**
 * Online play, as one interface with two implementations:
 * - server.ts: Socket.IO to the Node server, which referees every game
 * - artifact.ts: the Claude artifact's shared database and live room
 * The screens only talk to this interface.
 */
import type { Challenge, ColorChoice, LobbyState } from '../../../shared/lobby.js';
import type { OnlineGame } from '../../../shared/online.js';

export type GameAction =
  | { type: 'move'; uci: string }
  | { type: 'resign' }
  | { type: 'abort' }
  | { type: 'draw-offer' }
  | { type: 'draw-answer'; accept: boolean }
  /** Claim a win on time (the artifact has no referee; the server flags by itself). */
  | { type: 'flag' };

export type Me = { id: string; name: string };

export interface OnlineTransport {
  readonly kind: 'server' | 'artifact';
  /** The signed-in player, or null if online play isn't available here. */
  me(): Promise<Me | null>;
  /** An unfinished game of yours, to resume. */
  activeGame(): Promise<string | null>;

  watchLobby(onChange: (lobby: LobbyState) => void): () => void;
  seek(timeControl: string): Promise<void>;
  cancelSeek(): Promise<void>;

  createChallenge(opts: { timeControl: string; color: ColorChoice; rated: boolean; to?: string | null }): Promise<Challenge>;
  getChallenge(id: string): Promise<Challenge>;
  cancelChallenge(id: string): Promise<void>;
  acceptChallenge(id: string): Promise<string>;
  declineChallenge(id: string): Promise<void>;

  /** A game of yours started (from pairing or a challenge you sent being accepted). */
  onGameStart(handler: (gameId: string) => void): () => void;
  /** Someone challenged you directly. */
  onIncomingChallenge(handler: (challenge: Challenge) => void): () => void;

  /**
   * Follows a game. `clockOffset` is added to Date.now() to read the clocks
   * (the server's clock may differ from this device's). `onGone` fires if the
   * game isn't live (it may have finished and been saved).
   */
  watchGame(id: string, onUpdate: (game: OnlineGame, clockOffset: number) => void, onGone: () => void): () => void;
  act(gameId: string, action: GameAction): Promise<void>;
}

export class OnlineActionError extends Error {}
