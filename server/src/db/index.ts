import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema.js';

// server/drizzle, found from src/db/ (dev, tests) or from the bundled dist/index.js (production).
const migrationsFolder = ['../../drizzle', '../drizzle']
  .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
  .find((dir) => existsSync(`${dir}/meta/_journal.json`))!;

/**
 * Both drivers expose the same Drizzle query builder, so the rest of the app
 * uses this one type. (PGlite is Postgres compiled to WASM, so the SQL is identical.)
 */
export type DB = NodePgDatabase<typeof schema>;

export type Database = { db: DB; close: () => Promise<void> };

type Options =
  | { databaseUrl: string }
  | { pgliteDir: string }
  | { inMemory: true };

export async function createDatabase(options: Options): Promise<Database> {
  if ('databaseUrl' in options) {
    const pool = new pg.Pool({ connectionString: options.databaseUrl });
    const db = drizzlePg({ client: pool, schema });
    await migratePg(db, { migrationsFolder });
    return { db, close: () => pool.end() };
  }

  let client: PGlite;
  if ('pgliteDir' in options) {
    mkdirSync(options.pgliteDir, { recursive: true });
    client = new PGlite(options.pgliteDir);
  } else {
    client = new PGlite();
  }
  const db = drizzlePglite({ client, schema });
  await migratePglite(db, { migrationsFolder });
  return { db: db as unknown as DB, close: () => client.close() };
}

export { schema };
