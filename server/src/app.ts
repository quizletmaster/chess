import { existsSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { loadUser } from './auth/session.js';
import type { DB } from './db/index.js';
import type { Env } from './env.js';
import { errorHandler } from './lib/http.js';
import { createAuthRouter } from './routes/auth.js';
import { createGamesRouter } from './routes/games.js';
import { createPuzzlesRouter } from './routes/puzzles.js';
import { createUsersRouter } from './routes/users.js';

type Options = {
  db: DB;
  env: Env;
  /** Folder with the built React app. Served in production so one server runs everything. */
  clientDist?: string;
};

export function createApp({ db, env, clientDist }: Options) {
  const app = express();
  app.disable('x-powered-by');
  if (env.isProduction) app.set('trust proxy', 1);

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', loadUser(db, env.isProduction));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', createAuthRouter({ db, env }));
  app.use('/api/users', createUsersRouter({ db }));
  app.use('/api/games', createGamesRouter({ db }));
  app.use('/api/puzzles', createPuzzlesRouter({ db }));
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (clientDist && existsSync(path.join(clientDist, 'index.html'))) {
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders(res, filePath) {
          // Vite puts content-hashed files in /assets, so they can be cached forever.
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    // Single-page app: every other URL gets index.html and React Router takes over.
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
