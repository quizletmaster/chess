# Notes for Claude Code

An online chess platform (chess.com-style), "Knightly". npm workspaces: `shared/` (pure logic), `server/` (Express + Socket.IO + Drizzle) and `client/` (React + Vite). Roadmap steps 1–7 are done; step 8 (social and polish) is next. See DEVELOPMENT.md (README.md is just the Play link).

The client builds three ways: the normal site (talks to the server); a Claude artifact (`npm run build:artifact`) that uses the artifact runtime (`window.claude.use`: db, user, room) instead of a server; and a static GitHub Pages copy (`npm run build:pages`, into `play/`) that keeps everything in the browser, has local players instead of accounts (`lib/localStore.ts`, `pages/WhoIsPlaying.tsx`) and no online play. `IS_ARTIFACT`, `IS_PAGES` and `HAS_ONLINE` in `client/src/config.ts` switch between them.

## Commands

- `npm run dev`: server on :3001 (API + /socket.io) and Vite on :5173 (proxies both)
- `npm test`: shared, server (API + live play) and client tests. Run it with `npm run typecheck` before calling a change done
- `npm run build`, `npm run build:artifact`, `npm run build:pages`
- GitHub Pages serves the repo root; `index.html` forwards to `play/`. After client changes, run `npm run build:pages` and commit `play/` so the live site updates
- After changing `server/src/db/schema.ts`: `npm run db:generate` and commit the new file in `server/drizzle/`
- `npm run puzzles`: regenerate the puzzle set (slow; Stockfish self-play)

## Conventions

- TypeScript strict everywhere. Server ESM with `.js` extensions in relative imports; it's bundled with esbuild so it can import `../../shared/*.js`.
- **Game logic lives in `shared/` as pure functions with tests.** The server (referee) and the artifact transport both call `shared/online.ts`. Never duplicate rules in a component.
- **Never trust the client.** The server validates every online move, replays saved games, and checks puzzle solutions itself.
- Online play goes through the `OnlineTransport` interface (`client/src/online/transport.ts`). Add a feature to both `server.ts` and `artifact.ts`, or it will only work in one build.
- Artifact data rules: store user ids, never names (look names up with `user.profiles`). Private data goes under `data/users/<id>/`. Locks (`acquire`) can't be released, so keep `ttlMs` at 1000. Every capability can be `null`, so degrade gracefully.
- Validate request bodies with zod via `parseBody`, throw `HttpError` for expected errors. The database is Postgres (PGlite locally and in tests), so only use SQL that works on both.
- UI: CSS variables in `client/src/styles.css`, no CSS framework. Fonts are bundled. Sounds are synthesized in `client/src/lib/sound.ts`. Branding is in `client/src/config.ts`.
- Use only open-source or original assets. Don't copy chess.com's name, logo, piece sets or artwork.
