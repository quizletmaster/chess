import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 20 }).notNull(),
    // Stored lower-cased. Nullable so we can support sign-in methods without email later.
    email: varchar('email', { length: 254 }),
    // scrypt hash; null for accounts that only use Google sign-in
    passwordHash: text('password_hash'),
    googleId: text('google_id'),
    // Used by matchmaking in a later step; everyone starts at 1200.
    rating: integer('rating').notNull().default(1200),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_username_lower_idx').on(sql`lower(${t.username})`),
    uniqueIndex('users_email_idx').on(t.email),
    uniqueIndex('users_google_id_idx').on(t.googleId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    // SHA-256 of the session token. The raw token only lives in the user's cookie.
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

/**
 * A finished game. Either side can be a user or the engine, so the same table
 * works for games against the computer now and player-vs-player games later.
 */
export const games = pgTable(
  'games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    whiteUserId: uuid('white_user_id').references(() => users.id, { onDelete: 'set null' }),
    blackUserId: uuid('black_user_id').references(() => users.id, { onDelete: 'set null' }),
    // Set when one side was played by Stockfish (1-8)
    engineLevel: integer('engine_level'),
    // '1-0' | '0-1' | '1/2-1/2'
    result: varchar('result', { length: 7 }).notNull(),
    // checkmate | resignation | timeout | stalemate | repetition | insufficient | fifty-move | agreement
    termination: varchar('termination', { length: 20 }).notNull(),
    // e.g. '5+0' (minutes + increment seconds) or 'none'
    timeControl: varchar('time_control', { length: 16 }).notNull(),
    pgn: text('pgn').notNull(),
    finalFen: text('final_fen').notNull(),
    plyCount: integer('ply_count').notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('games_white_user_idx').on(t.whiteUserId, t.endedAt),
    index('games_black_user_idx').on(t.blackUserId, t.endedAt),
  ],
);

export type User = typeof users.$inferSelect;
export type Game = typeof games.$inferSelect;
