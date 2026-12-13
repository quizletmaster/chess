import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import type { DB } from '../db/index.js';
import { puzzleAttempts, users, type User } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { checkSolution, puzzleById, ratePuzzle } from '../../../shared/puzzles.js';

const attemptSchema = z.object({
  puzzleId: z.string().min(1).max(16),
  /** The solver's moves in UCI, up to and including a wrong one. */
  moves: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).max(10),
});

async function profileOf(db: DB, user: User) {
  const attempts = await db
    .select({ puzzleId: puzzleAttempts.puzzleId, solved: puzzleAttempts.solved })
    .from(puzzleAttempts)
    .where(eq(puzzleAttempts.userId, user.id));
  return {
    rating: user.puzzleRating,
    rd: user.puzzleRd,
    vol: user.puzzleVol,
    solved: attempts.filter((a) => a.solved).map((a) => a.puzzleId),
    attempted: attempts.map((a) => a.puzzleId),
  };
}

export function createPuzzlesRouter({ db }: { db: DB }) {
  const router = Router();

  router.get('/me', requireUser, async (req, res) => {
    res.json({ profile: await profileOf(db, req.user!) });
  });

  /**
   * Records the first try at a puzzle. The server checks the moves itself, and
   * only the first try changes the rating.
   */
  router.post('/attempts', requireUser, async (req, res) => {
    const { puzzleId, moves } = parseBody(attemptSchema, req.body);
    const puzzle = puzzleById(puzzleId);
    if (!puzzle) throw new HttpError(404, 'Puzzle not found.');
    const user = req.user!;
    const solved = checkSolution(puzzle, moves);

    const [existing] = await db
      .select()
      .from(puzzleAttempts)
      .where(and(eq(puzzleAttempts.userId, user.id), eq(puzzleAttempts.puzzleId, puzzleId)))
      .limit(1);
    if (existing) {
      res.json({ solved, change: 0, counted: false, profile: await profileOf(db, user) });
      return;
    }

    const next = ratePuzzle({ rating: user.puzzleRating, rd: user.puzzleRd, vol: user.puzzleVol }, puzzle, solved);
    await db.insert(puzzleAttempts).values({ userId: user.id, puzzleId, solved }).onConflictDoNothing();
    const [updated] = await db
      .update(users)
      .set({ puzzleRating: next.rating, puzzleRd: next.rd, puzzleVol: next.vol })
      .where(eq(users.id, user.id))
      .returning();
    res.json({
      solved,
      change: Math.round(next.rating) - Math.round(user.puzzleRating),
      counted: true,
      profile: await profileOf(db, updated),
    });
  });

  return router;
}
