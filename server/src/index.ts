import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { createApp } from './app.js';
import { createDatabase } from './db/index.js';
import { LiveHub } from './live/hub.js';

const database = env.databaseUrl
  ? await createDatabase({ databaseUrl: env.databaseUrl })
  : await createDatabase({ pgliteDir: env.pgliteDir });

const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));
const app = createApp({ db: database.db, env, clientDist });

const server = app.listen(env.port, () => {
  const where = env.databaseUrl ? 'Postgres' : `local database at ${env.pgliteDir}`;
  console.log(`API server running on http://localhost:${env.port} (${where})`);
});

// Real-time play (Socket.IO) shares the HTTP server.
const hub = new LiveHub(server, database.db);

async function shutdown() {
  hub.close();
  server.close();
  await database.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
