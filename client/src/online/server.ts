import { io, type Socket } from 'socket.io-client';
import type { Challenge, GameUpdate, LobbyState } from '../../../shared/lobby.js';
import { OnlineActionError, type GameAction, type Me, type OnlineTransport } from './transport';

type Reply = { ok?: boolean; error?: string } & Record<string, unknown>;

/** Online play through the Node server over Socket.IO. */
export class ServerTransport implements OnlineTransport {
  readonly kind = 'server' as const;
  private socket: Socket;

  constructor(private user: Me | null) {
    this.socket = io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
  }

  close() {
    this.socket.close();
  }

  private call<T = Reply>(event: string, data: object = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      this.socket.timeout(10_000).emit(event, data, (err: Error | null, reply: Reply) => {
        if (err) return reject(new OnlineActionError("Can't reach the game server."));
        if (reply?.error) return reject(new OnlineActionError(reply.error));
        resolve(reply as T);
      });
    });
  }

  async me() {
    return this.user;
  }

  async activeGame() {
    const reply = await this.call<{ activeGameId: string | null }>('lobby:watch');
    return reply.activeGameId;
  }

  watchLobby(onChange: (lobby: LobbyState) => void) {
    const join = () => this.call<{ lobby: LobbyState }>('lobby:watch').then((r) => onChange(r.lobby), () => {});
    this.socket.on('lobby:update', onChange);
    this.socket.on('connect', join);
    void join();
    return () => {
      this.socket.off('lobby:update', onChange);
      this.socket.off('connect', join);
      this.socket.emit('lobby:unwatch');
    };
  }

  async seek(timeControl: string) {
    await this.call('seek:start', { timeControl });
  }
  async cancelSeek() {
    await this.call('seek:cancel');
  }

  async createChallenge(opts: Parameters<OnlineTransport['createChallenge']>[0]) {
    return (await this.call<{ challenge: Challenge }>('challenge:create', opts)).challenge;
  }
  async getChallenge(id: string) {
    return (await this.call<{ challenge: Challenge }>('challenge:get', { id })).challenge;
  }
  async cancelChallenge(id: string) {
    await this.call('challenge:cancel', { id });
  }
  async acceptChallenge(id: string) {
    return (await this.call<{ gameId: string }>('challenge:accept', { id })).gameId;
  }
  async declineChallenge(id: string) {
    await this.call('challenge:decline', { id });
  }

  onGameStart(handler: (gameId: string) => void) {
    const fn = ({ gameId }: { gameId: string }) => handler(gameId);
    this.socket.on('game:start', fn);
    return () => void this.socket.off('game:start', fn);
  }

  onIncomingChallenge(handler: (c: Challenge) => void) {
    this.socket.on('challenge:incoming', handler);
    return () => void this.socket.off('challenge:incoming', handler);
  }

  watchGame(id: string, onUpdate: Parameters<OnlineTransport['watchGame']>[1], onGone: () => void) {
    const deliver = ({ game, serverNow }: GameUpdate) => {
      if (game.id === id) onUpdate(game, serverNow - Date.now());
    };
    const join = () =>
      this.socket.timeout(10_000).emit('game:watch', { id }, (err: Error | null, reply: Reply & Partial<GameUpdate>) => {
        if (err) return;
        if (reply?.error === 'not-live') onGone();
        else if (reply?.game) deliver(reply as GameUpdate);
      });
    this.socket.on('game:state', deliver);
    // Re-join after a reconnect and catch up on anything missed.
    this.socket.on('connect', join);
    join();
    return () => {
      this.socket.off('game:state', deliver);
      this.socket.off('connect', join);
      this.socket.emit('game:unwatch', { id });
    };
  }

  async act(gameId: string, action: GameAction) {
    if (action.type === 'flag') return; // the server flags by itself
    const { type, ...rest } = action;
    await this.call(`game:${type}`, { id: gameId, ...rest });
  }
}
