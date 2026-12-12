import { existsSync } from 'node:fs';

// Load server/.env if it exists (Node 20.12+ built-in, no dotenv needed).
if (existsSync('.env')) process.loadEnvFile('.env');

const isProduction = process.env.NODE_ENV === 'production';

export const env = {
  isProduction,
  port: Number(process.env.PORT ?? 3001),
  appUrl: (process.env.APP_URL ?? (isProduction ? '' : 'http://localhost:5173')).replace(/\/$/, ''),
  databaseUrl: process.env.DATABASE_URL || undefined,
  pgliteDir: process.env.PGLITE_DIR ?? './data/pglite',
  google:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }
      : null,
};

export type Env = typeof env;
