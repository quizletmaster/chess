import { eq, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { GoogleOAuth, randomToken, type GoogleClaims } from '../auth/google.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  deleteSession,
  setSessionCookie,
} from '../auth/session.js';
import type { DB } from '../db/index.js';
import { users } from '../db/schema.js';
import type { Env } from '../env.js';
import { HttpError, isUniqueViolation, parseBody } from '../lib/http.js';
import { rateLimit } from '../lib/rateLimit.js';
import { USERNAME_RE, generateUsername, isUsernameTaken, selfUser } from '../lib/users.js';

const usernameSchema = z
  .string({ error: 'Username is required.' })
  .trim()
  .regex(USERNAME_RE, { error: 'Username must be 3-20 characters: letters, numbers, _ or -.' });

const emailSchema = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ error: 'Enter a valid email address.' }));

const passwordSchema = z
  .string({ error: 'Password is required.' })
  .min(8, { error: 'Password must be at least 8 characters.' })
  .max(200, { error: 'Password is too long.' });

const signupSchema = z.object({ username: usernameSchema, email: emailSchema, password: passwordSchema });
const loginSchema = z.object({
  login: z.string({ error: 'Enter your username or email.' }).trim().min(1, { error: 'Enter your username or email.' }),
  password: z.string({ error: 'Password is required.' }).min(1, { error: 'Password is required.' }),
});

const OAUTH_COOKIE_PATH = '/api/auth/google';

export function createAuthRouter({ db, env }: { db: DB; env: Env }) {
  const router = Router();
  const secure = env.isProduction;
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

  async function startSession(res: Response, userId: string) {
    const { token, expiresAt } = await createSession(db, userId);
    setSessionCookie(res, token, expiresAt, secure);
  }

  router.get('/me', (req, res) => {
    res.json({ user: req.user ? selfUser(req.user) : null });
  });

  router.get('/providers', (_req, res) => {
    res.json({ google: env.google !== null });
  });

  router.post('/signup', limiter, async (req, res) => {
    const { username, email, password } = parseBody(signupSchema, req.body);

    if (await isUsernameTaken(db, username)) throw new HttpError(409, 'That username is taken.');
    const [existingEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existingEmail) throw new HttpError(409, 'An account with that email already exists.');

    let user;
    try {
      [user] = await db
        .insert(users)
        .values({ username, email, passwordHash: await hashPassword(password) })
        .returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, 'That username or email is already in use.');
      throw err;
    }
    await startSession(res, user.id);
    res.status(201).json({ user: selfUser(user) });
  });

  router.post('/login', limiter, async (req, res) => {
    const { login, password } = parseBody(loginSchema, req.body);
    const isEmail = login.includes('@');
    const [user] = await db
      .select()
      .from(users)
      .where(
        isEmail ? eq(users.email, login.toLowerCase()) : sql`lower(${users.username}) = ${login.toLowerCase()}`,
      )
      .limit(1);

    const ok = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !ok) {
      if (user && !user.passwordHash) {
        throw new HttpError(401, 'This account uses Google sign-in. Use "Continue with Google".');
      }
      throw new HttpError(401, 'Wrong username/email or password.');
    }
    await startSession(res, user.id);
    res.json({ user: selfUser(user) });
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token) await deleteSession(db, token);
    clearSessionCookie(res, secure);
    res.json({ ok: true });
  });

  // ---- Google sign-in (only active when GOOGLE_CLIENT_ID/SECRET are set) ----

  const google = env.google
    ? new GoogleOAuth(env.google.clientId, env.google.clientSecret, `${env.appUrl}/api/auth/google/callback`)
    : null;

  router.get('/google', (_req, res) => {
    if (!google) throw new HttpError(404, 'Google sign-in is not configured.');
    const state = randomToken();
    const codeVerifier = randomToken();
    const url = google.authorizationUrl(state, codeVerifier);
    const cookieOpts = { httpOnly: true, sameSite: 'lax' as const, secure, path: OAUTH_COOKIE_PATH, maxAge: 10 * 60 * 1000 };
    res.cookie('g_state', state, cookieOpts);
    res.cookie('g_verifier', codeVerifier, cookieOpts);
    res.redirect(url.toString());
  });

  router.get('/google/callback', async (req, res) => {
    const fail = () => res.redirect(`${env.appUrl}/login?error=google`);
    if (!google) return fail();

    const { code, state } = req.query;
    const storedState = req.cookies?.g_state;
    const verifier = req.cookies?.g_verifier;
    res.clearCookie('g_state', { path: OAUTH_COOKIE_PATH });
    res.clearCookie('g_verifier', { path: OAUTH_COOKIE_PATH });
    if (typeof code !== 'string' || typeof state !== 'string' || state !== storedState || typeof verifier !== 'string') {
      return fail();
    }

    let claims: GoogleClaims;
    try {
      claims = await google.exchangeCode(code, verifier);
    } catch (err) {
      console.error('Google sign-in failed', err);
      return fail();
    }

    const email = claims.email_verified && claims.email ? claims.email.toLowerCase() : null;

    let [user] = await db.select().from(users).where(eq(users.googleId, claims.sub)).limit(1);
    if (!user && email) {
      // Link Google to an existing account with the same verified email.
      const [byEmail] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (byEmail) {
        [user] = await db.update(users).set({ googleId: claims.sub }).where(eq(users.id, byEmail.id)).returning();
      }
    }
    if (!user) {
      const seed = claims.given_name ?? claims.name ?? email?.split('@')[0] ?? 'player';
      [user] = await db
        .insert(users)
        .values({ username: await generateUsername(db, seed), email, googleId: claims.sub })
        .returning();
    }

    await startSession(res, user.id);
    res.redirect(`${env.appUrl}/`);
  });

  return router;
}
