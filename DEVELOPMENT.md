# Developing Knightly

Everything about running, building and deploying the project. To just play, open **https://quizletmaster.github.io/chess/**.

Knightly runs three ways from the same code:

- **The full site:** a Node server with accounts, Postgres and real-time play over WebSockets.
- **A Claude artifact:** one page that uses the viewer's Claude account instead of accounts, and the artifact's own database and live room instead of a server.
- **GitHub Pages:** a static copy in `play/` (computer, puzzles, analysis; no online play). Instead of accounts it has local players: "Who's playing?" lets several people share one browser, each with their own games and puzzle rating, with no passwords. The repo root's `index.html` forwards to it.

![Home page](docs/screenshots/home.png)

## Features

**Online play (steps 5–6)**
- Quick pairing by time control (1+0, 3+2, 5+0, 10+0, 15+10). The rating range widens the longer you wait.
- Challenges: send a link (full site), challenge someone who's online, or leave an open challenge in the lobby.
- A little ringtone and a ringing card when someone challenges you or a game starts.
- The server is the referee: it validates every move, runs the clocks and flags, and handles resign, draw offers, abort, rematch and reconnects.
- **Glicko-2 ratings** (the system Lichess uses), shown with a "?" while provisional. Rated games save each player's rating change.

**Analysis and puzzles (step 7)**
- **Game review:** Stockfish checks every position, then gives each side's accuracy, an evaluation graph, and marks inaccuracies, mistakes and blunders with the better move.
- **Analysis board:** move pieces for both sides, with live engine lines (three lines), an evaluation bar, best-move arrows, and FEN/PGN import.
- **Puzzles:** 160 positions taken from real blunders (mates in 1–3, winning material, hanging pieces), with a Glicko-2 puzzle rating, hints and streaks. The server checks solutions itself.

**Playing the computer (steps 1–4)**
- Stockfish 19 (WebAssembly, in the browser) at 8 levels, from ~400 to 2500+.
- Drag or click to move, legal-move dots, promotion picker, clocks with increments, move list and replay.
- Accounts (email + password, optional Google), profiles with stats, and saved game history.

**Look and feel**
- Walnut-and-maple board in a wooden frame, a handwritten scoresheet, tournament-clock faces, and ivory buttons in a dark club room.
- Checkmate animation: the king topples, a shockwave ripples out and a banner drops.
- Synthesized sounds (no audio files): wooden move knocks, game-end jingles and the challenge ringtone, with a mute button.

| Online game | Game review |
| --- | --- |
| ![Online game with a challenge arriving](docs/screenshots/online.png) | ![Game review](docs/screenshots/review.png) |
| **Puzzles** | **Analysis board** |
| ![Puzzle solved with checkmate](docs/screenshots/puzzles.png) | ![Analysis board](docs/screenshots/analysis.png) |

## Tech stack

| Part | Choice |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router |
| Board | [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT) |
| Rules | [chess.js](https://github.com/jhlywa/chess.js), on the client and the server |
| Engine | [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite in a Web Worker, with a pure-JS fallback |
| Backend | Node.js, Express 5, Socket.IO, esbuild |
| Database | PostgreSQL via Drizzle ORM. Locally it's **PGlite** (Postgres in WASM), so there's nothing to install |
| Ratings | Glicko-2 (`shared/glicko2.ts`), tested against Glickman's worked example |
| Fonts | Big Shoulders Display, Barlow, Caveat (SIL Open Font License, bundled) |
| Tests | Vitest + Supertest + Socket.IO client |

## Getting started

You need **Node.js 20.12 or newer**.

```bash
git clone https://github.com/quizletmaster/chess.git
cd chess
npm install
npm run dev
```

Open http://localhost:5173. To try online play on one computer, open a second browser (or a private window) and sign up as another player.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API + WebSockets on :3001 and the web app on :5173, with hot reload |
| `npm test` | Shared logic, server (API + live play) and client tests |
| `npm run typecheck` | Type-checks every package |
| `npm run build` | Builds the web app and bundles the server |
| `npm start` | Runs the built server, which also serves the web app |
| `npm run build:artifact` | Builds the Claude artifact version into `client/dist-artifact/` |
| `npm run build:pages` | Rebuilds the GitHub Pages copy in `play/`. Commit it to update the live site |
| `npm run puzzles -- --count 160` | Regenerates `shared/puzzles.json` with Stockfish (takes about 20 minutes) |
| `npm run db:generate` | Creates a SQL migration after you change `server/src/db/schema.ts` |

## Configuration

Copy `.env.example` to `server/.env`. Everything is optional for local development.

| Variable | Purpose |
| --- | --- |
| `PORT` | Server port (default `3001`) |
| `APP_URL` | Public URL of the site. Required in production for Google sign-in |
| `DATABASE_URL` | Postgres connection string. If empty, PGlite is used |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Turns on "Continue with Google" (redirect URI: `<APP_URL>/api/auth/google/callback`) |

## Deploying the full site

One Node service plus Postgres:

```bash
npm install && npm run build
NODE_ENV=production APP_URL=https://your-domain.com DATABASE_URL=postgres://... npm start
```

Any host that supports WebSockets works (Render, Railway, Fly.io). Serve it over HTTPS. Live games are kept in the server's memory, so run **one instance** for now. Running several needs a shared store such as Redis (roadmap step 9).

## The GitHub Pages version

GitHub Pages serves this repo's main branch from the root. `index.html` at the root forwards visitors to `play/`, which holds a static build of the client (`npm run build:pages`). It has no server, so games and puzzle progress are kept in the visitor's browser (per local player, see `client/src/lib/localStore.ts`) and online play is hidden. After changing the client, run `npm run build:pages` and commit `play/` to update the site.

## The Claude artifact version

`npm run build:artifact` builds a single page plus the engine and font files. In the artifact:

- **Accounts** are the viewer's Claude account (`user` capability).
- **Game history and puzzle rating** live in each viewer's private folder in the artifact's database.
- **Online games** are shared database documents, changed only under a short lock and only through the shared rules in `shared/online.ts`. Each player keeps their own rating in `ratings/<id>`.
- **Who's online** comes from the artifact's live room (presence).

To play someone, share the artifact and give them **edit or contributor access**. Viewers can watch but can't make moves. There's no central server here, so each device runs its own clock. Clocks can be a second or two apart if the devices' clocks differ.

## Project structure

```
shared/                 Pure logic used by the server and both clients (tested)
  online.ts             Online game rules: moves, clocks, flags, draws, abort, ratings
  glicko2.ts            Glicko-2 ratings
  review.ts             Game review maths (winning chances, accuracy, marks)
  puzzles.ts/.json      Puzzle set and solution checking
  clock.ts, status.ts, material.ts, lobby.ts
server/src/
  live/hub.ts           Socket.IO: pairing, challenges, live games, saving results
  routes/               auth, users, games, puzzles
client/src/
  online/               Online play: one interface, a server version and an artifact version
  engine/               Stockfish worker, live analysis, game review
  pages/                Home, PlayOnline, OnlineGame, PlayComputer, Puzzles, Analysis, GameReplay, Profile
  components/           ChessBoard, CheckmateFx, EvalBar, EvalGraph, MoveList (scoresheet), …
scripts/generate-puzzles.mjs   Builds the puzzle set from Stockfish self-play
```

## Roadmap

- [x] **1–4.** Stack, chess libraries, board vs Stockfish, accounts and history
- [x] **5. Real-time multiplayer:** server-refereed games, clocks, draw offers, rematch, reconnects
- [x] **6. Matchmaking and ratings:** pairing queue, Glicko-2, challenges and links
- [x] **7. Analysis and puzzles:** game review, analysis board, puzzle trainer
- [ ] **8. Social and polish:** chat, friends, leaderboards, board and piece themes
- [ ] **9. Safety and launch:** Redis for live games and rate limits, anti-cheat signals, reporting and moderation, monitoring

## Licensing notes

- **Stockfish** is GPLv3. It's loaded as a separate engine file with its license beside it (`stockfish/COPYING.txt`).
- **react-chessboard** and its pieces are MIT. The fonts are under the SIL Open Font License.
- The puzzles were generated for this project from Stockfish self-play.
- "Knightly" and the logo are placeholders. Change `APP_NAME` in `client/src/config.ts`. Don't use chess.com's name, logo, pieces or artwork.
