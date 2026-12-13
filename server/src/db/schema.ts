import { sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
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
    // Glicko-2 rating for online games (see shared/glicko2.ts).
    rating: doublePrecision('rating').notNull().default(1500),
    ratingRd: doublePrecision('rating_rd').notNull().default(350),
    ratingVol: doublePrecision('rating_vol').notNull().default(0.06),
    // Separate Glicko-2 rating for puzzles.
    puzzleRating: doublePrecision('puzzle_rating').notNull().default(1500),
    puzzleRd: doublePrecision('puzzle_rd').notNull().default(350),
    puzzleVol: doublePrecision('puzzle_vol').notNull().default(0.06),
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
    // Online games: whether ratings changed, and each player's rating before the game and the change.
    rated: boolean('rated').notNull().default(false),
    whiteRating: integer('white_rating'),
    blackRating: integer('black_rating'),
    whiteRatingDiff: integer('white_rating_diff'),
    blackRatingDiff: integer('black_rating_diff'),
    endedAt: timestamp('ended_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('games_white_user_idx').on(t.whiteUserId, t.endedAt),
    index('games_black_user_idx').on(t.blackUserId, t.endedAt),
  ],
);

/** First try at each puzzle per user; only the first try changes the puzzle rating. */
export const puzzleAttempts = pgTable(
  'puzzle_attempts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    puzzleId: varchar('puzzle_id', { length: 16 }).notNull(),
    solved: boolean('solved').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.puzzleId] })],
);

export type User = typeof users.$inferSelect;
export type Game = typeof games.$inferSelect;
