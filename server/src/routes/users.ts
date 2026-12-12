import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import type { DB } from '../db/index.js';
import { users } from '../db/schema.js';
import { getUserStats, listGamesForUser } from '../lib/games.js';
import { HttpError, isUniqueViolation, parseBody } from '../lib/http.js';
import { USERNAME_RE, findUserByUsername, publicUser, selfUser } from '../lib/users.js';

const updateMeSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(USERNAME_RE, { error: 'Username must be 3-20 characters: letters, numbers, _ or -.' }),
});

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export function createUsersRouter({ db }: { db: DB }) {
  const router = Router();

  router.patch('/me', requireUser, async (req, res) => {
    const { username } = parseBody(updateMeSchema, req.body);
    const me = req.user!;
    const existing = await findUserByUsername(db, username);
    if (existing && existing.id !== me.id) throw new HttpError(409, 'That username is taken.');
    try {
      const [updated] = await db.update(users).set({ username }).where(eq(users.id, me.id)).returning();
      res.json({ user: selfUser(updated) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, 'That username is taken.');
      throw err;
    }
  });

  router.get('/:username', async (req, res) => {
    const user = await findUserByUsername(db, req.params.username);
    if (!user) throw new HttpError(404, 'Player not found.');
    res.json({ user: publicUser(user), stats: await getUserStats(db, user.id) });
  });

  router.get('/:username/games', async (req, res) => {
    const user = await findUserByUsername(db, req.params.username);
    if (!user) throw new HttpError(404, 'Player not found.');
    const page = pageSchema.safeParse(req.query);
    if (!page.success) throw new HttpError(400, 'Invalid page.');
    const { limit, offset } = page.data;
    // Fetch one extra row to know whether there is another page.
    const rows = await listGamesForUser(db, user.id, limit + 1, offset);
    res.json({ games: rows.slice(0, limit), hasMore: rows.length > limit });
  });

  return router;
}
