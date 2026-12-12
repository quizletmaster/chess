# Notes for Claude Code

An online chess platform (chess.com-style). npm workspaces monorepo: `client/` (React + Vite) and `server/` (Express + Drizzle). See README.md for features and the roadmap; steps 1–4 are done, step 5 (real-time multiplayer) is next.

## Commands

- `npm run dev`: API on :3001 + Vite on :5173 (proxies `/api`)
- `npm test`: server API tests (Vitest + Supertest, in-memory PGlite) and client unit tests
- `npm run typecheck`, then `npm run build`
- After changing `server/src/db/schema.ts`, run `npm run db:generate` and commit the new file in `server/drizzle/`

Run `npm test` and `npm run typecheck` before you call a change done.

## Conventions

- TypeScript everywhere, strict mode. The server uses ESM with `.js` extensions in relative imports (NodeNext).
- **Never trust the client.** The server replays every game with chess.js before saving (`server/src/lib/games.ts`). Multiplayer must keep the server as the source of truth for moves and clocks.
- Validate request bodies with zod via `parseBody`; throw `HttpError` for expected errors. Express 5 forwards async errors to `errorHandler`.
- The database is Postgres. Locally and in tests it's PGlite, so only use SQL that works on both.
- The game clock (`client/src/game/clock.ts`) and game-over rules (`client/src/game/status.ts`) are pure functions with tests. Keep them pure so they can move to the server for online games.
- The `games` table supports two humans (`white_user_id`, `black_user_id`) or one human plus the engine (`engine_level`).
- UI: dark theme, CSS variables in `client/src/styles.css`. No CSS framework. Branding is in `client/src/config.ts`.
- Use only open-source/original assets. Don't copy chess.com's name, logo, piece sets or UI artwork.
