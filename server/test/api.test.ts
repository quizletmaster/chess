import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase, type Database } from '../src/db/index.js';
import type { Env } from '../src/env.js';

const env: Env = {
  isProduction: false,
  port: 0,
  appUrl: 'http://localhost:5173',
  databaseUrl: undefined,
  pgliteDir: '',
  google: null,
};

let database: Database;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  database = await createDatabase({ inMemory: true });
  app = createApp({ db: database.db, env });
});

afterAll(async () => {
  await database.close();
});

const FOOLS_MATE = '1. f3 e5 2. g4 Qh4#';

async function signUp(username: string, email = `${username.toLowerCase()}@example.com`) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/signup').send({ username, email, password: 'correct horse' });
  expect(res.status).toBe(201);
  return agent;
}

describe('auth', () => {
  it('signs up, stays logged in with the cookie, and logs out', async () => {
    const agent = request.agent(app);
    const signup = await agent
      .post('/api/auth/signup')
      .send({ username: 'Alice', email: 'Alice@Example.com', password: 'hunter22hunter' });
    expect(signup.status).toBe(201);
    expect(signup.body.user).toMatchObject({ username: 'Alice', email: 'alice@example.com', rating: 1500, provisional: true });
    expect(signup.body.user.passwordHash).toBeUndefined();
    expect(signup.headers['set-cookie'][0]).toMatch(/sid=.*HttpOnly/i);

    const me = await agent.get('/api/auth/me');
    expect(me.body.user.username).toBe('Alice');

    await agent.post('/api/auth/logout').expect(200);
    const after = await agent.get('/api/auth/me');
    expect(after.body.user).toBeNull();
  });

  it('rejects duplicate usernames (case-insensitive) and emails', async () => {
    await signUp('Bob');
    const dupName = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'bob', email: 'other@example.com', password: 'password123' });
    expect(dupName.status).toBe(409);

    const dupEmail = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'Bobby', email: 'BOB@example.com', password: 'password123' });
    expect(dupEmail.status).toBe(409);
  });

  it('validates signup input', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'x', email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Username/);
  });

  it('logs in with username or email, and rejects a wrong password', async () => {
    await signUp('Carol');
    const byName = await request(app).post('/api/auth/login').send({ login: 'carol', password: 'correct horse' });
    expect(byName.status).toBe(200);
    const byEmail = await request(app)
      .post('/api/auth/login')
      .send({ login: 'CAROL@example.com', password: 'correct horse' });
    expect(byEmail.status).toBe(200);
    const wrong = await request(app).post('/api/auth/login').send({ login: 'Carol', password: 'nope nope' });
    expect(wrong.status).toBe(401);
  });

  it('reports which sign-in providers are available', async () => {
    const res = await request(app).get('/api/auth/providers');
    expect(res.body).toEqual({ google: false });
  });
});

describe('games', () => {
  it('requires login to save a game', async () => {
    const res = await request(app)
      .post('/api/games')
      .send({ pgn: FOOLS_MATE, playerColor: 'black', engineLevel: 3, result: '0-1', termination: 'checkmate', timeControl: 'none' });
    expect(res.status).toBe(401);
  });

  it('saves a verified game, shows it in history and on the profile', async () => {
    const agent = await signUp('Dave');
    const save = await agent
      .post('/api/games')
      .send({ pgn: FOOLS_MATE, playerColor: 'black', engineLevel: 3, result: '0-1', termination: 'checkmate', timeControl: '5+0' });
    expect(save.status).toBe(201);

    const game = await request(app).get(`/api/games/${save.body.id}`);
    expect(game.status).toBe(200);
    expect(game.body.game).toMatchObject({
      white: null,
      black: { username: 'Dave' },
      engineLevel: 3,
      result: '0-1',
      termination: 'checkmate',
      plyCount: 4,
    });
    expect(game.body.game.pgn).toContain('[White "Stockfish (Level 3)"]');
    expect(game.body.game.pgn).toContain('[TimeControl "300+0"]');
    expect(game.body.game.pgn).toContain('Qh4#');

    // A resignation loss too, so the stats have both results.
    await agent
      .post('/api/games')
      .send({ pgn: '1. e4 e5 2. Nf3', playerColor: 'white', engineLevel: 5, result: '0-1', termination: 'resignation', timeControl: 'none' })
      .expect(201);

    const profile = await request(app).get('/api/users/dave');
    expect(profile.body.user.username).toBe('Dave');
    expect(profile.body.stats).toEqual({ games: 2, wins: 1, losses: 1, draws: 0 });

    const history = await request(app).get('/api/users/Dave/games?limit=1');
    expect(history.body.games).toHaveLength(1);
    expect(history.body.hasMore).toBe(true);
    const page2 = await request(app).get('/api/users/Dave/games?limit=1&offset=1');
    expect(page2.body.hasMore).toBe(false);
  });

  it('rejects illegal moves and results that do not match the board', async () => {
    const agent = await signUp('Erin');
    const base = { playerColor: 'white', engineLevel: 1, timeControl: 'none' };

    const illegal = await agent.post('/api/games').send({ ...base, pgn: '1. e4 e5 2. Ke3', result: '1-0', termination: 'resignation' });
    expect(illegal.status).toBe(400);

    const fakeMate = await agent.post('/api/games').send({ ...base, pgn: '1. e4 e5 2. Nf3', result: '1-0', termination: 'checkmate' });
    expect(fakeMate.status).toBe(400);

    const wrongWinner = await agent.post('/api/games').send({ ...base, pgn: FOOLS_MATE, result: '1-0', termination: 'checkmate' });
    expect(wrongWinner.status).toBe(400);

    const tooShort = await agent.post('/api/games').send({ ...base, pgn: '1. e4', result: '0-1', termination: 'resignation' });
    expect(tooShort.status).toBe(400);
  });

  it('returns 404 for unknown games and players', async () => {
    await request(app).get('/api/games/not-a-uuid').expect(404);
    await request(app).get('/api/games/00000000-0000-0000-0000-000000000000').expect(404);
    await request(app).get('/api/users/nobody-here').expect(404);
  });
});

describe('profile', () => {
  it('lets a user change their username', async () => {
    const agent = await signUp('Frank');
    await signUp('Grace');
    const taken = await agent.patch('/api/users/me').send({ username: 'grace' });
    expect(taken.status).toBe(409);
    const ok = await agent.patch('/api/users/me').send({ username: 'FrankTheTank' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.username).toBe('FrankTheTank');
    await request(app).get('/api/users/franktheTANK').expect(200);
  });
});

describe('puzzles', () => {
  it('rates the first try only, and checks the moves on the server', async () => {
    const { PUZZLES } = await import('../../shared/puzzles.js');
    const puzzle = PUZZLES.find((p) => p.kind === 'mateIn2') ?? PUZZLES[0];
    const solution = puzzle.moves.filter((_, i) => i % 2 === 1);
    const agent = await signUp('Hana');

    const me = await agent.get('/api/puzzles/me');
    expect(me.body.profile).toMatchObject({ rating: 1500, solved: [], attempted: [] });

    const first = await agent.post('/api/puzzles/attempts').send({ puzzleId: puzzle.id, moves: solution });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ solved: true, counted: true });
    expect(first.body.change).toBeGreaterThan(0);
    expect(first.body.profile.solved).toEqual([puzzle.id]);

    // A second try doesn't count again.
    const again = await agent.post('/api/puzzles/attempts').send({ puzzleId: puzzle.id, moves: solution });
    expect(again.body).toMatchObject({ counted: false, change: 0 });

    // A wrong answer on another puzzle lowers the rating.
    const other = PUZZLES.find((p) => p.id !== puzzle.id && p.kind === 'advantage')!;
    const wrong = await agent.post('/api/puzzles/attempts').send({ puzzleId: other.id, moves: ['a2a3'] });
    expect(wrong.body).toMatchObject({ solved: false, counted: true });
    expect(wrong.body.change).toBeLessThan(0);
  });

  it('needs a login and a real puzzle', async () => {
    await request(app).get('/api/puzzles/me').expect(401);
    const agent = await signUp('Ivan');
    await agent.post('/api/puzzles/attempts').send({ puzzleId: 'nope', moves: [] }).expect(404);
  });
});
