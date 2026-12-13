/**
 * Real-time play over Socket.IO. The server is the referee: it keeps every live
 * game in memory, validates moves with the shared rules, runs the clocks,
 * pairs players, and saves finished games with their rating changes.
 */
import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { eq, inArray } from 'drizzle-orm';
import { Server, type Socket } from 'socket.io';
import { SESSION_COOKIE, validateSession } from '../auth/session.js';
import type { DB } from '../db/index.js';
import { games, users, type User } from '../db/schema.js';
import { isProvisional } from '../../../shared/glicko2.js';
import { assignColors, pairingRange, type Challenge, type ColorChoice, type LobbyState, type OnlinePerson } from '../../../shared/lobby.js';
import {
  ONLINE_TIME_CONTROLS,
  OnlineError,
  abort,
  answerDraw,
  applyMove,
  checkFlag,
  colorOf,
  newOnlineGame,
  offerDraw,
  ratingAfter,
  replay,
  resign,
  type OnlineGame,
  type OnlinePlayer,
} from '../../../shared/online.js';

type Ack = (response: Record<string, unknown>) => void;
type Seek = { userId: string; timeControl: string; since: number };
type LiveEntry = { game: OnlineGame; timer?: NodeJS.Timeout };

const FINISHED_GAME_TTL_MS = 10 * 60 * 1000;
const CHALLENGE_TTL_MS = 30 * 60 * 1000;

function parseCookie(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export class LiveHub {
  readonly io: Server;
  private live = new Map<string, LiveEntry>();
  private seeks = new Map<string, Seek>(); // by user id
  private challenges = new Map<string, Challenge>();
  private sockets = new Map<string, Set<Socket>>(); // user id -> sockets
  private names = new Map<string, OnlinePerson>();
  private matcher: NodeJS.Timeout;
  private lobbyTimer: NodeJS.Timeout | null = null;

  constructor(
    httpServer: HttpServer,
    private db: DB,
  ) {
    this.io = new Server(httpServer, { path: '/socket.io', serveClient: false });
    this.io.use(async (socket, next) => {
      try {
        const token = parseCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
        const session = token ? await validateSession(db, token) : null;
        socket.data.userId = session?.user.id ?? null;
        next();
      } catch (err) {
        next(err as Error);
      }
    });
    this.io.on('connection', (socket) => this.onConnection(socket));
    this.matcher = setInterval(() => void this.matchmake(), 1000);
  }

  close() {
    clearInterval(this.matcher);
    for (const entry of this.live.values()) clearTimeout(entry.timer);
    this.io.close();
  }

  // ------------------------------------------------------------------ connections

  private async onConnection(socket: Socket) {
    const userId: string | null = socket.data.userId;
    if (userId) {
      const set = this.sockets.get(userId) ?? new Set();
      set.add(socket);
      this.sockets.set(userId, set);
      socket.join(`user:${userId}`);
      await this.refreshPerson(userId);
      this.broadcastLobby();
    }

    const handle = (event: string, fn: (data: Record<string, unknown>, uid: string) => Promise<unknown> | unknown) => {
      socket.on(event, async (data: Record<string, unknown>, ack?: Ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        if (!userId) return reply({ error: 'Log in to play online.' });
        try {
          reply({ ok: true, ...((await fn(data ?? {}, userId)) as object) });
        } catch (err) {
          if (err instanceof OnlineError) reply({ error: err.message });
          else {
            console.error(err);
            reply({ error: 'Something went wrong.' });
          }
        }
      });
    };

    socket.on('lobby:watch', (_: unknown, ack?: Ack) => {
      socket.join('lobby');
      ack?.({ ok: true, lobby: this.lobbyFor(userId), activeGameId: userId ? (this.activeGameOf(userId)?.id ?? null) : null });
    });
    socket.on('lobby:unwatch', () => socket.leave('lobby'));

    socket.on('game:watch', ({ id }: { id: string }, ack?: Ack) => {
      const entry = this.live.get(String(id));
      if (!entry) return ack?.({ error: 'not-live' });
      socket.join(`game:${id}`);
      ack?.({ ok: true, game: entry.game, serverNow: Date.now() });
    });
    socket.on('game:unwatch', ({ id }: { id: string }) => socket.leave(`game:${id}`));

    handle('seek:start', ({ timeControl }, uid) => {
      const tc = String(timeControl);
      if (!(ONLINE_TIME_CONTROLS as readonly string[]).includes(tc)) throw new OnlineError('Pick a time control.');
      if (this.activeGameOf(uid)) throw new OnlineError('Finish your current game first.');
      this.seeks.set(uid, { userId: uid, timeControl: tc, since: Date.now() });
      this.setStatus(uid, 'seeking');
      void this.matchmake();
      return {};
    });
    handle('seek:cancel', (_, uid) => {
      this.seeks.delete(uid);
      this.setStatus(uid, 'idle');
      return {};
    });

    handle('challenge:create', async ({ timeControl, color, rated, to }, uid) => {
      const tc = String(timeControl);
      if (!(ONLINE_TIME_CONTROLS as readonly string[]).includes(tc)) throw new OnlineError('Pick a time control.');
      if (to && to === uid) throw new OnlineError("You can't challenge yourself.");
      const me = await this.refreshPerson(uid);
      const challenge: Challenge = {
        id: randomUUID().slice(0, 8),
        by: { id: uid, name: me.name, rating: me.rating, provisional: me.provisional },
        to: to ? String(to) : null,
        timeControl: tc,
        color: (['white', 'black', 'random'].includes(String(color)) ? color : 'random') as ColorChoice,
        rated: rated !== false,
        status: 'open',
        gameId: null,
        createdAt: Date.now(),
      };
      this.challenges.set(challenge.id, challenge);
      if (challenge.to) this.io.to(`user:${challenge.to}`).emit('challenge:incoming', challenge);
      this.broadcastLobby();
      setTimeout(() => this.expireChallenge(challenge.id), CHALLENGE_TTL_MS).unref();
      return { challenge };
    });
    handle('challenge:get', ({ id }) => {
      const c = this.challenges.get(String(id));
      if (!c) throw new OnlineError('That challenge has expired.');
      return { challenge: c };
    });
    handle('challenge:accept', async ({ id }, uid) => {
      const c = this.challenges.get(String(id));
      if (!c || c.status !== 'open') throw new OnlineError('That challenge is no longer open.');
      if (c.by.id === uid) throw new OnlineError("That's your own challenge.");
      if (c.to && c.to !== uid) throw new OnlineError('That challenge is for someone else.');
      const { whiteId, blackId } = assignColors(c.by.id, uid, c.color);
      const game = await this.startGame(whiteId, blackId, c.timeControl, c.rated);
      c.status = 'accepted';
      c.gameId = game.id;
      this.io.to(`user:${c.by.id}`).emit('challenge:update', c);
      this.broadcastLobby();
      return { gameId: game.id };
    });
    handle('challenge:decline', ({ id }, uid) => {
      const c = this.challenges.get(String(id));
      if (!c || c.to !== uid) return {};
      c.status = 'declined';
      this.challenges.delete(c.id);
      this.io.to(`user:${c.by.id}`).emit('challenge:update', c);
      this.broadcastLobby();
      return {};
    });
    handle('challenge:cancel', ({ id }, uid) => {
      const c = this.challenges.get(String(id));
      if (!c || c.by.id !== uid) return {};
      c.status = 'cancelled';
      this.challenges.delete(c.id);
      if (c.to) this.io.to(`user:${c.to}`).emit('challenge:update', c);
      this.broadcastLobby();
      return {};
    });

    const gameAction = (event: string, fn: (game: OnlineGame, side: 'w' | 'b', data: Record<string, unknown>) => OnlineGame) =>
      handle(event, async (data, uid) => {
        const entry = this.live.get(String(data.id));
        if (!entry) throw new OnlineError('That game has ended.');
        const side = colorOf(entry.game, uid);
        if (!side) throw new OnlineError("You're not playing in this game.");
        await this.update(entry, fn(entry.game, side, data));
        return {};
      });
    gameAction('game:move', (g, side, d) => applyMove(g, side, String(d.uci), Date.now()));
    gameAction('game:resign', (g, side) => resign(g, side, Date.now()));
    gameAction('game:abort', (g, side) => abort(g, side, Date.now()));
    gameAction('game:draw-offer', (g, side) => offerDraw(g, side));
    gameAction('game:draw-answer', (g, side, d) => answerDraw(g, side, d.accept === true, Date.now()));

    socket.on('disconnect', () => {
      if (!userId) return;
      const set = this.sockets.get(userId);
      set?.delete(socket);
      if (set && set.size === 0) {
        this.sockets.delete(userId);
        this.seeks.delete(userId);
        for (const c of this.challenges.values()) if (c.by.id === userId) this.challenges.delete(c.id);
        this.names.delete(userId);
      }
      this.broadcastLobby();
    });
  }

  // ------------------------------------------------------------------ lobby

  private async refreshPerson(userId: string): Promise<OnlinePerson> {
    const [u] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    const person: OnlinePerson = {
      id: userId,
      name: u?.username ?? 'Player',
      rating: Math.round(u?.rating ?? 1500),
      provisional: isProvisional(u?.ratingRd ?? 350),
      status: this.activeGameOf(userId) ? 'playing' : this.seeks.has(userId) ? 'seeking' : 'idle',
    };
    this.names.set(userId, person);
    return person;
  }

  private setStatus(userId: string, status: OnlinePerson['status']) {
    const p = this.names.get(userId);
    if (p) p.status = status;
    this.broadcastLobby();
  }

  private lobbyFor(userId: string | null): LobbyState {
    return {
      online: [...this.names.values()],
      challenges: [...this.challenges.values()].filter((c) => c.status === 'open' && (c.to === null || c.to === userId || c.by.id === userId)),
    };
  }

  private broadcastLobby() {
    if (this.lobbyTimer) return;
    this.lobbyTimer = setTimeout(async () => {
      this.lobbyTimer = null;
      const sockets = await this.io.in('lobby').fetchSockets();
      for (const s of sockets) s.emit('lobby:update', this.lobbyFor(s.data.userId ?? null));
    }, 150);
  }

  private expireChallenge(id: string) {
    const c = this.challenges.get(id);
    if (c && c.status === 'open') {
      this.challenges.delete(id);
      this.broadcastLobby();
    }
  }

  // ------------------------------------------------------------------ matchmaking

  private async matchmake() {
    const now = Date.now();
    const waiting = [...this.seeks.values()].sort((a, b) => a.since - b.since);
    const taken = new Set<string>();
    for (const a of waiting) {
      if (taken.has(a.userId)) continue;
      const pa = this.names.get(a.userId);
      for (const b of waiting) {
        if (b === a || taken.has(b.userId) || b.timeControl !== a.timeControl) continue;
        const pb = this.names.get(b.userId);
        const range = pairingRange(now - Math.min(a.since, b.since));
        if (pa && pb && Math.abs(pa.rating - pb.rating) > range) continue;
        taken.add(a.userId);
        taken.add(b.userId);
        this.seeks.delete(a.userId);
        this.seeks.delete(b.userId);
        const { whiteId, blackId } = assignColors(a.userId, b.userId, 'random');
        await this.startGame(whiteId, blackId, a.timeControl, true);
        break;
      }
    }
  }

  // ------------------------------------------------------------------ games

  activeGameOf(userId: string) {
    for (const { game } of this.live.values()) {
      if (game.status === 'active' && (game.white.id === userId || game.black.id === userId)) return game;
    }
    return null;
  }

  private async startGame(whiteId: string, blackId: string, timeControl: string, rated: boolean) {
    const rows = await this.db.select().from(users).where(inArray(users.id, [whiteId, blackId]));
    const player = (id: string): OnlinePlayer => {
      const u = rows.find((r) => r.id === id) as User;
      return { id, name: u.username, glicko: { rating: u.rating, rd: u.ratingRd, vol: u.ratingVol } };
    };
    const game = newOnlineGame({ id: randomUUID(), white: player(whiteId), black: player(blackId), timeControl, rated, now: Date.now() });
    const entry: LiveEntry = { game };
    this.live.set(game.id, entry);
    for (const id of [whiteId, blackId]) {
      this.seeks.delete(id);
      for (const c of this.challenges.values()) if (c.by.id === id && c.status === 'open') this.challenges.delete(c.id);
      this.setStatus(id, 'playing');
      this.io.to(`user:${id}`).emit('game:start', { gameId: game.id });
    }
    this.scheduleFlag(entry);
    return game;
  }

  private scheduleFlag(entry: LiveEntry) {
    clearTimeout(entry.timer);
    const { game } = entry;
    if (game.status !== 'active' || !game.clock.running || game.clock.startedAt === null) return;
    const left = (game.clock.running === 'w' ? game.clock.white : game.clock.black) - (Date.now() - game.clock.startedAt);
    entry.timer = setTimeout(() => {
      const flagged = checkFlag(entry.game, Date.now());
      if (flagged) void this.update(entry, flagged);
      else this.scheduleFlag(entry);
    }, Math.max(0, left) + 20);
  }

  private async update(entry: LiveEntry, next: OnlineGame) {
    const ended = entry.game.status === 'active' && next.status !== 'active';
    entry.game = next;
    this.io.to(`game:${next.id}`).emit('game:state', { game: next, serverNow: Date.now() });
    this.scheduleFlag(entry);
    if (ended) {
      for (const p of [next.white, next.black]) this.setStatus(p.id, 'idle');
      if (next.status === 'over') await this.saveFinished(next);
      setTimeout(() => this.live.delete(next.id), FINISHED_GAME_TTL_MS).unref();
    }
  }

  private async saveFinished(game: OnlineGame) {
    const chess = replay(game);
    const [minutes, increment] = game.timeControl.split('+').map(Number);
    chess.setHeader('Event', game.rated ? 'Rated online game' : 'Casual online game');
    chess.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
    chess.setHeader('White', game.white.name);
    chess.setHeader('Black', game.black.name);
    chess.setHeader('Result', game.result!);
    chess.setHeader('WhiteElo', String(Math.round(game.white.glicko.rating)));
    chess.setHeader('BlackElo', String(Math.round(game.black.glicko.rating)));
    chess.setHeader('TimeControl', `${minutes * 60}+${increment}`);
    chess.setHeader('Termination', game.termination ?? '');

    await this.db.insert(games).values({
      id: game.id,
      whiteUserId: game.white.id,
      blackUserId: game.black.id,
      result: game.result!,
      termination: game.termination!,
      timeControl: game.timeControl,
      pgn: chess.pgn(),
      finalFen: chess.fen(),
      plyCount: game.moves.length,
      rated: game.rated,
      whiteRating: Math.round(game.white.glicko.rating),
      blackRating: Math.round(game.black.glicko.rating),
      whiteRatingDiff: game.ratingDiff?.white ?? null,
      blackRatingDiff: game.ratingDiff?.black ?? null,
    });
    if (game.rated) {
      for (const side of ['w', 'b'] as const) {
        const next = ratingAfter(game, side);
        const id = side === 'w' ? game.white.id : game.black.id;
        await this.db.update(users).set({ rating: next.rating, ratingRd: next.rd, ratingVol: next.vol }).where(eq(users.id, id));
        await this.refreshPerson(id);
      }
      this.broadcastLobby();
    }
  }
}
