# Knightly — an online chess platform

Play chess against Stockfish in the browser, create an account, and keep a history of every game.

This is the first part of a chess.com-style platform: **steps 1–4** of the roadmap below are done.

![Playing against Stockfish](docs/screenshots/play.png)

## What works today

**Playing**
- Full chess rules via [chess.js](https://github.com/jhlywa/chess.js): castling, en passant, promotion (with a piece picker), check, checkmate, stalemate, threefold repetition, the 50-move rule and insufficient material
- Drag-and-drop **or** click-to-move, with dots on legal squares, last-move and check highlights, and right-click arrows
- Play against **Stockfish 19** (WebAssembly, runs in the browser) at 8 levels, from ~400 to 2500+
- Play as White, Black or random
- Clocks: no clock, 1+0, 3+2, 5+0, 10+0, 15+10, 30+0, with increments, low-time warning and loss on time (a draw if the opponent can't mate)
- Move list, stepping back through the game (buttons or arrow keys), flip board, captured pieces and material count
- Resign (with confirmation), abort before move 2, rematch

**Accounts**
- Sign up and log in with username/email and password (scrypt hashes, httpOnly session cookies, rate-limited)
- Optional **Continue with Google**
- Profile page with games, wins, losses, draws and win rate, plus a paginated game history
- Every finished game is saved automatically; the server replays the moves to reject illegal games or fake results
- Game replay page with PGN download/copy
- Change your username

## Tech stack

| Part | Choice |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router |
| Board UI | [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT) |
| Chess rules | chess.js (client and server) |
| Engine | [Stockfish.js](https://github.com/nmrugg/stockfish.js) lite, single-threaded, in a Web Worker |
| Backend | Node.js, Express 5, TypeScript |
| Database | PostgreSQL via Drizzle ORM. Locally it uses **PGlite** (Postgres compiled to WASM), so you don't need to install Postgres |
| Tests | Vitest + Supertest |

## Getting started

You need **Node.js 20.12 or newer**.

```bash
git clone https://github.com/quizletmaster/chess.git
cd chess
npm install
npm run dev
```

Open http://localhost:5173. The API runs on port 3001 and Vite forwards `/api` to it.

The first run creates a local database in `server/data/`. Delete that folder to start fresh.

### Useful scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the API and the web app with hot reload |
| `npm test` | Runs server API tests and client unit tests |
| `npm run typecheck` | Type-checks both packages |
| `npm run build` | Builds the web app and the server |
| `npm start` | Runs the built server, which also serves the web app |
| `npm run db:generate` | Creates a new SQL migration after you edit `server/src/db/schema.ts` |

Migrations in `server/drizzle/` are applied automatically when the server starts.

## Configuration

Copy `.env.example` to `server/.env`. Everything is optional for local development.

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (default `3001`) |
| `APP_URL` | Public URL of the site (default `http://localhost:5173` in development). Required in production for Google sign-in |
| `DATABASE_URL` | Postgres connection string. If empty, PGlite is used |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Turns on "Continue with Google" |

### Turning on Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** of type *Web application*.
2. Add the authorized redirect URI `http://localhost:5173/api/auth/google/callback` (and your production URL's equivalent later).
3. Put the client ID and secret in `server/.env` and restart `npm run dev`. The Google button appears on the login and signup pages.

## Deploying

The server serves the built web app, so you deploy a single Node service plus a Postgres database:

```bash
npm install
npm run build
NODE_ENV=production APP_URL=https://your-domain.com DATABASE_URL=postgres://... npm start
```

Any Node host works (Render, Railway, Fly.io). Neon and Supabase have free Postgres tiers. In production, cookies are marked `Secure`, so serve the site over HTTPS.

## Project structure

```
client/                 React app
  src/components/       ChessBoard, MoveList, PlayerBar, NavBar, …
  src/pages/            Home, PlayComputer, AuthPage, Profile, GameReplay
  src/engine/           Stockfish worker wrapper and difficulty levels
  src/game/             Clock, game-over rules, material count (pure functions + tests)
  scripts/              Copies the Stockfish engine into public/ on install
server/                 Express API
  src/routes/           auth, users, games
  src/auth/             Passwords, sessions, Google OAuth
  src/db/               Drizzle schema and database setup
  drizzle/              SQL migrations
  test/                 API tests
```

## Roadmap

- [x] **1. Stack and project setup**
- [x] **2. Chess libraries** (chess.js, react-chessboard, Stockfish WASM)
- [x] **3. Playable board** against the computer, with clocks
- [x] **4. Accounts**, profiles and game history
- [ ] **5. Real-time multiplayer**: WebSockets (Socket.IO), server-validated moves and server-side clocks, reconnects, draw offers. The `games` table already has `white_user_id` / `black_user_id` for this
- [ ] **6. Matchmaking and ratings**: Glicko-2, a pairing queue per time control, challenge links. Users already have a `rating` column
- [ ] **7. Analysis and puzzles**: post-game Stockfish review, eval bar, the Lichess open puzzle database
- [ ] **8. Social and polish**: chat, friends, leaderboards, board/piece themes, sounds
- [ ] **9. Safety and launch**: Redis-backed rate limits, anti-cheat signals, reporting and moderation, monitoring

## Licensing notes

- **Stockfish** is GPLv3. It is loaded as a separate engine file, and its license is copied next to it (`client/public/stockfish/COPYING.txt`). If you change and redistribute the engine, you must share those changes.
- **react-chessboard** and its piece set are MIT-licensed.
- The name "Knightly" and the logo are placeholders. Change `APP_NAME` in `client/src/config.ts`.
- Don't use chess.com's name, logo, pieces or artwork.
