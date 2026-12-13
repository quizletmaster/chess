import { sql } from 'drizzle-orm';
import { isProvisional } from '../../../shared/glicko2.js';
import type { DB } from '../db/index.js';
import { users, type User } from '../db/schema.js';

export const USERNAME_RE = /^[A-Za-z0-9_-]{3,20}$/;

/** The fields any visitor may see about a user. */
export function publicUser(user: User) {
  return {
    id: user.id,
    username: user.username,
    rating: Math.round(user.rating),
    provisional: isProvisional(user.ratingRd),
    puzzleRating: Math.round(user.puzzleRating),
    createdAt: user.createdAt.toISOString(),
  };
}

/** The fields the logged-in user sees about themselves. */
export function selfUser(user: User) {
  return {
    ...publicUser(user),
    email: user.email,
    hasPassword: user.passwordHash !== null,
    googleLinked: user.googleId !== null,
  };
}

export async function findUserByUsername(db: DB, username: string) {
  const [user] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${username.toLowerCase()}`)
    .limit(1);
  return user;
}

export async function isUsernameTaken(db: DB, username: string) {
  return (await findUserByUsername(db, username)) !== undefined;
}

/** Turns a name like "Magnus Carlsen" into a free username like "MagnusCarlsen" or "MagnusCarlsen2". */
export async function generateUsername(db: DB, seed: string) {
  let base = seed.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
  if (base.length < 3) base = `player${base}`.slice(0, 16);
  if (!(await isUsernameTaken(db, base))) return base;
  for (let i = 0; i < 50; i++) {
    const candidate = `${base}${Math.floor(Math.random() * 9000) + 1000}`;
    if (!(await isUsernameTaken(db, candidate))) return candidate;
  }
  throw new Error('Could not generate a free username');
}
