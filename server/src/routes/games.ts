import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import type { DB } from '../db/index.js';
import { games } from '../db/schema.js';
import { HttpError, parseBody } from '../lib/http.js';
import { InvalidGameError, RESULTS, TERMINATIONS, engineName, getGame, verifyGame } from '../lib/games.js';

const saveGameSchema = z.object({
  pgn: z.string().min(1).max(20_000),
  playerColor: z.enum(['white', 'black']),
  engineLevel: z.number().int().min(1).max(8),
  result: z.enum(RESULTS),
  termination: z.enum(TERMINATIONS),
  timeControl: z.string().regex(/^(none|\d{1,3}\+\d{1,3})$/, { error: 'Invalid time control.' }),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createGamesRouter({ db }: { db: DB }) {
  const router = Router();

  /** Saves a finished game against the computer to the logged-in user's history. */
  router.post('/', requireUser, async (req, res) => {
    const body = parseBody(saveGameSchema, req.body);
    const user = req.user!;

    let chess;
    try {
      chess = verifyGame(body);
    } catch (err) {
      if (err instanceof InvalidGameError) throw new HttpError(400, err.message);
      throw err;
    }

    const userIsWhite = body.playerColor === 'white';
    const now = new Date();
    chess.setHeader('Event', 'Casual game vs computer');
    chess.setHeader('Date', now.toISOString().slice(0, 10).replace(/-/g, '.'));
    chess.setHeader('White', userIsWhite ? user.username : engineName(body.engineLevel));
    chess.setHeader('Black', userIsWhite ? engineName(body.engineLevel) : user.username);
    chess.setHeader('Result', body.result);
    chess.setHeader('TimeControl', body.timeControl === 'none' ? '-' : timeControlToPgn(body.timeControl));
    chess.setHeader('Termination', body.termination);

    const [game] = await db
      .insert(games)
      .values({
        whiteUserId: userIsWhite ? user.id : null,
        blackUserId: userIsWhite ? null : user.id,
        engineLevel: body.engineLevel,
        result: body.result,
        termination: body.termination,
        timeControl: body.timeControl,
        pgn: chess.pgn(),
        finalFen: chess.fen(),
        plyCount: chess.history().length,
        endedAt: now,
      })
      .returning({ id: games.id });

    res.status(201).json({ id: game.id });
  });

  router.get('/:id', async (req, res) => {
    if (!UUID_RE.test(req.params.id)) throw new HttpError(404, 'Game not found.');
    const game = await getGame(db, req.params.id);
    if (!game) throw new HttpError(404, 'Game not found.');
    res.json({ game });
  });

  return router;
}

/** '5+3' -> '300+3' (PGN uses seconds). */
function timeControlToPgn(tc: string) {
  const [minutes, increment] = tc.split('+').map(Number);
  return `${minutes * 60}+${increment}`;
}
