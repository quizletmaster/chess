import type { AddressInfo } from 'node:net';
import type { Server as HttpServer } from 'node:http';
import { io as connect, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase, type Database } from '../src/db/index.js';
import type { Env } from '../src/env.js';
import { LiveHub } from '../src/live/hub.js';

const env: Env = { isProduction: false, port: 0, appUrl: 'http://localhost', databaseUrl: undefined, pgliteDir: '', google: null };
let database: Database;
let server: HttpServer;
let hub: LiveHub;
let base: string;
const clients: Socket[] = [];

beforeAll(async () => {
  database = await createDatabase({ inMemory: true });
  const app = createApp({ db: database.db, env });
  server = app.listen(0);
  hub = new LiveHub(server, database.db);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  clients.forEach((c) => c.close());
  hub.close();
  await new Promise((r) => server.close(r));
  await database.close();
});

async function player(name: string) {
  const res = await request(base).post('/api/auth/signup').send({ username: name, email: `${name}@x.com`, password: 'password123' });
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  const socket = connect(base, { path: '/socket.io', extraHeaders: { cookie }, transports: ['websocket'] });
  clients.push(socket);
  await new Promise((r) => socket.on('connect', () => r(null)));
  return { socket, id: res.body.user.id as string, cookie };
}

const call = (s: Socket, event: string, data: object = {}) =>
  new Promise<Record<string, any>>((resolve) => s.emit(event, data, resolve));
const next = (s: Socket, event: string) => new Promise<any>((resolve) => s.once(event, resolve));

describe('live play', () => {
  it('pairs two seekers, plays a game to checkmate, saves it and updates ratings', async () => {
    const a = await player('Ana');
    const b = await player('Ben');
    const startA = next(a.socket, 'game:start');
    const startB = next(b.socket, 'game:start');
    expect(await call(a.socket, 'seek:start', { timeControl: '3+2' })).toMatchObject({ ok: true });
    expect(await call(b.socket, 'seek:start', { timeControl: '3+2' })).toMatchObject({ ok: true });
    const { gameId } = await startA;
    expect((await startB).gameId).toBe(gameId);

    const watch = await call(a.socket, 'game:watch', { id: gameId });
    await call(b.socket, 'game:watch', { id: gameId });
    const game = watch.game;
    const white = game.white.id === a.id ? a : b;
    const black = white === a ? b : a;

    expect(await call(black.socket, 'game:move', { id: gameId, uci: 'e7e5' })).toMatchObject({ error: "It isn't your turn." });
    for (const [p, uci] of [[white, 'f2f3'], [black, 'e7e5'], [white, 'g2g4']] as const) {
      expect(await call(p.socket, 'game:move', { id: gameId, uci })).toMatchObject({ ok: true });
    }
    const final = next(white.socket, 'game:state');
    await call(black.socket, 'game:move', { id: gameId, uci: 'd8h4' });
    const { game: over } = await final;
    expect(over).toMatchObject({ status: 'over', result: '0-1', termination: 'checkmate' });
    expect(over.ratingDiff.black).toBeGreaterThan(0);

    // Saved with both players and ratings.
    await new Promise((r) => setTimeout(r, 100));
    const saved = await request(base).get(`/api/games/${gameId}`);
    expect(saved.body.game).toMatchObject({ result: '0-1', plyCount: 4 });
    const blackName = black === a ? 'Ana' : 'Ben';
    const profile = await request(base).get(`/api/users/${blackName}`);
    expect(profile.body.user.rating).toBeGreaterThan(1500);
  });

  it('sends a direct challenge that the other player accepts', async () => {
    const c = await player('Cyd');
    const d = await player('Dia');
    const incoming = next(d.socket, 'challenge:incoming');
    const created = await call(c.socket, 'challenge:create', { timeControl: '5+0', color: 'white', rated: false, to: d.id });
    expect(created.challenge).toMatchObject({ to: d.id, rated: false });
    expect((await incoming).id).toBe(created.challenge.id);

    const update = next(c.socket, 'challenge:update');
    const accepted = await call(d.socket, 'challenge:accept', { id: created.challenge.id });
    expect(accepted.gameId).toBeTruthy();
    expect((await update).gameId).toBe(accepted.gameId);
    const { game } = await call(c.socket, 'game:watch', { id: accepted.gameId });
    expect(game.white.id).toBe(c.id); // challenger asked for White
    // Aborting before two moves saves nothing.
    expect(await call(c.socket, 'game:abort', { id: accepted.gameId })).toMatchObject({ ok: true });
  });

  it('refuses guests', async () => {
    const guest = connect(base, { path: '/socket.io', transports: ['websocket'] });
    clients.push(guest);
    await new Promise((r) => guest.on('connect', () => r(null)));
    expect(await call(guest, 'seek:start', { timeControl: '3+2' })).toMatchObject({ error: 'Log in to play online.' });
  });
});
