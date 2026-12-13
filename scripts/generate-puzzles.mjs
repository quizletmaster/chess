#!/usr/bin/env node
/**
 * Generates the puzzle set in shared/puzzles.json, Lichess-style:
 * Stockfish plays imperfect games against itself, and every time one side
 * blunders into a forced mate or a clear loss of material, the position just
 * before the blunder becomes a puzzle. Each solving move is checked to be the
 * only good move.
 *
 *   node scripts/generate-puzzles.mjs --count 160 --workers 2
 *
 * Puzzle format (same idea as the Lichess puzzle database):
 *   fen:   position BEFORE the opponent's move
 *   moves: UCI moves; moves[0] is the opponent's blunder, then solver / reply / solver ...
 *   rating, themes
 */
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Chess } = require('chess.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', 'shared', 'puzzles.json');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const COUNT = Number(args.count ?? 160);
const WORKERS = Number(args.workers ?? 2);
// How many of each kind we want, so the set covers every difficulty.
const QUOTA = { mateIn1: 0.15, mateIn2: 0.25, mateIn3: 0.15, advantage: 0.35, hangingPiece: 0.1 };

// ---------------------------------------------------------------- engine

function createEngine() {
  const listeners = new Set();
  const sf = require('stockfish')('lite-single', (line) => {
    for (const l of [...listeners]) l(line);
  });
  const send = (cmd) => sf.processCommand(cmd);
  const waitFor = (match) =>
    new Promise((resolve) => {
      const l = (line) => {
        if (match(line)) {
          listeners.delete(l);
          resolve(line);
        }
      };
      listeners.add(l);
    });
  let queue = Promise.resolve();
  const run = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };
  // In Node the engine can answer synchronously inside send(), so always start
  // listening before sending a command.
  const request = (cmd, match) => {
    const reply = waitFor(match);
    send(cmd);
    return reply;
  };
  const ready = (async () => {
    await request('uci', (l) => l === 'uciok');
    await request('isready', (l) => l === 'readyok');
  })();

  return {
    /** Lines (best first) with score from the side to move's view: {move, cp, mate, pv}. */
    analyse(fen, { depth, multipv = 1 }) {
      return run(async () => {
        await ready;
        send(`setoption name MultiPV value ${multipv}`);
        send('setoption name Skill Level value 20');
        send(`position fen ${fen}`);
        const lines = new Map();
        const collect = (line) => {
          if (!line.startsWith('info ') || !line.includes(' pv ')) return;
          const d = Number(/ depth (\d+)/.exec(line)?.[1]);
          const k = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
          const mate = / score mate (-?\d+)/.exec(line);
          const cp = / score cp (-?\d+)/.exec(line);
          const pv = line.split(' pv ')[1].trim().split(' ');
          lines.set(k, { depth: d, move: pv[0], pv, mate: mate ? Number(mate[1]) : null, cp: cp ? Number(cp[1]) : null });
        };
        listeners.add(collect);
        await request(`go depth ${depth}`, (l) => l.startsWith('bestmove'));
        listeners.delete(collect);
        return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      });
    },
    /** A move from a deliberately weaker engine, for the self-play games. */
    weakMove(fen, skill, depth) {
      return run(async () => {
        await ready;
        send('setoption name MultiPV value 1');
        send(`setoption name Skill Level value ${skill}`);
        send(`position fen ${fen}`);
        const line = await request(`go depth ${depth}`, (l) => l.startsWith('bestmove'));
        return line.split(' ')[1];
      });
    },
    newGame() {
      return run(async () => {
        await ready;
        send('ucinewgame');
        await request('isready', (l) => l === 'readyok');
      });
    },
    quit: () => sf.terminate(),
  };
}

// ---------------------------------------------------------------- helpers

/** Score in centipawns from the side to move's view; mates count as ±(10000 - distance). */
const value = (line) => (line.mate !== null ? Math.sign(line.mate) * (10000 - Math.abs(line.mate)) : line.cp);
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function play(chess, uci) {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function puzzleRating(kind, solverMoves, firstMove) {
  const base = { mateIn1: 850, mateIn2: 1450, mateIn3: 1900, advantage: [0, 1150, 1600, 2000][solverMoves] };
  let r = base[kind] ?? 1500;
  if (firstMove.san.includes('+')) r -= 120; // checks are the first thing people look at
  else if (!firstMove.captured) r += 180; // a quiet first move is harder to see
  if (firstMove.captured && VALUES[firstMove.piece] > VALUES[firstMove.captured] + 1) r += 120; // a sacrifice
  r += Math.round((Math.random() - 0.5) * 160);
  return Math.max(500, Math.min(2600, r));
}

// ---------------------------------------------------------------- puzzle finding

/**
 * Looks at position `fen` (after the opponent's move `prevUci` from `prevFen`).
 * Returns a puzzle or null.
 */
async function findPuzzle(engine, prevFen, prevUci, fen, prevEval) {
  const quick = await engine.analyse(fen, { depth: 10, multipv: 2 });
  if (!quick.length) return { puzzle: null, evalHere: 0 };
  const evalHere = value(quick[0]);
  const best = quick[0];

  const isMate = best.mate !== null && best.mate > 0 && best.mate <= 3;
  const isAdvantage = !isMate && best.cp !== null && best.cp >= 280;
  // The opponent must have blundered into it: for material, they weren't already
  // losing; for a mate, the mate wasn't already there before their move.
  if (prevEval === null) return { puzzle: null, evalHere };
  if (isAdvantage && prevEval < -200) return { puzzle: null, evalHere };
  if (isMate && prevEval < -1200) return { puzzle: null, evalHere };
  if (!isMate && !isAdvantage) return { puzzle: null, evalHere };

  const deep = await engine.analyse(fen, { depth: 17, multipv: 2 });
  if (!deep.length) return { puzzle: null, evalHere };
  const [d1, d2] = deep;

  const chess = new Chess(fen);
  const solution = [];

  if (d1.mate !== null && d1.mate > 0 && d1.mate <= 3) {
    const n = d1.mate;
    // The first move must be the only mate (a second mate of the same length is ambiguous).
    if (d2 && d2.mate !== null && d2.mate > 0 && d2.mate <= n) return { puzzle: null, evalHere };
    const pv = d1.pv.slice(0, 2 * n - 1);
    if (pv.length < 2 * n - 1) return { puzzle: null, evalHere };
    for (let i = 0; i < pv.length; i++) {
      // Later solving moves must be unique too (the final mate may have alternatives - any mate is accepted).
      if (i > 0 && i % 2 === 0 && i < pv.length - 1) {
        const check = await engine.analyse(chess.fen(), { depth: 15, multipv: 2 });
        if (check[1] && check[1].mate !== null && check[1].mate > 0 && check[1].mate <= check[0].mate) {
          return { puzzle: null, evalHere };
        }
      }
      try {
        play(chess, pv[i]);
      } catch {
        return { puzzle: null, evalHere };
      }
      solution.push(pv[i]);
    }
    if (!chess.isCheckmate()) return { puzzle: null, evalHere };
    const kind = `mateIn${n}`;
    const first = new Chess(fen).move({ from: pv[0].slice(0, 2), to: pv[0].slice(2, 4), promotion: pv[0][4] });
    return { puzzle: build(prevFen, prevUci, solution, kind, puzzleRating(kind, n, first), [kind]), evalHere };
  }

  // Material-winning tactic: one clearly best move, ahead by a lot afterwards.
  if (d1.cp === null || d1.cp < 280) return { puzzle: null, evalHere };
  if (d2 && value(d1) - value(d2) < 220) return { puzzle: null, evalHere };
  // Skip plain recaptures of a piece the opponent just took - those aren't puzzles.
  const prevMove = new Chess(prevFen).move({ from: prevUci.slice(0, 2), to: prevUci.slice(2, 4), promotion: prevUci[4] });
  if (prevMove.captured && d1.move.slice(2, 4) === prevUci.slice(2, 4)) return { puzzle: null, evalHere };

  let line = d1.pv;
  let solverMoves = 0;
  for (let i = 0; i < 5 && i < line.length; i++) {
    if (i % 2 === 0) {
      // Solver's turn: keep going only while the best move is clearly the only one.
      if (i > 0) {
        const check = await engine.analyse(chess.fen(), { depth: 15, multipv: 2 });
        if (!check[0] || (check[1] && value(check[0]) - value(check[1]) < 220) || value(check[0]) < 250) break;
        line = [...line.slice(0, i), ...check[0].pv];
      }
      solverMoves += 1;
    }
    try {
      play(chess, line[i]);
    } catch {
      break;
    }
    solution.push(line[i]);
  }
  // Always end on a solving move.
  if (solution.length % 2 === 0) solution.pop();
  solverMoves = Math.ceil(solution.length / 2);
  if (solverMoves < 1) return { puzzle: null, evalHere };
  const afterFirst = new Chess(fen);
  const first = afterFirst.move({ from: solution[0].slice(0, 2), to: solution[0].slice(2, 4), promotion: solution[0][4] });
  // "Take the piece they left undefended" in one move is a different, easier kind of puzzle.
  const hanging =
    solverMoves === 1 && first.captured && !afterFirst.moves({ verbose: true }).some((m) => m.to === first.to);
  const kind = hanging ? 'hangingPiece' : 'advantage';
  const themes = [kind, solverMoves === 1 ? 'oneMove' : solverMoves === 2 ? 'short' : 'long'];
  if (first.captured === undefined && !first.san.includes('+')) themes.push('quietMove');
  if (first.san.includes('+')) themes.push('check');
  return {
    puzzle: build(prevFen, prevUci, solution, kind, puzzleRating(kind === 'hangingPiece' ? 'advantage' : kind, solverMoves, first) - (hanging ? 250 : 0), themes),
    evalHere,
  };
}

function build(fen, prevUci, solution, kind, rating, themes) {
  const moves = [prevUci, ...solution];
  const id = createHash('sha1').update(fen + moves.join(' ')).digest('base64url').slice(0, 6);
  return { id, fen, moves, rating, themes, kind };
}

// ---------------------------------------------------------------- worker: play games, report puzzles

async function worker() {
  const engine = createEngine();
  for (;;) {
    await engine.newGame();
    const chess = new Chess();
    const skill = [2, 4, 6, 8, 10][Math.floor(Math.random() * 5)];
    // Eval of the current position from the view of the side about to move.
    // When that side then blunders, this tells us they weren't already lost.
    let evalBeforeMove = 0;
    let ply = 0;
    while (!chess.isGameOver() && ply < 140) {
      const fenBefore = chess.fen();
      let uci;
      if (ply < 4 || Math.random() < 0.22) {
        const moves = chess.moves({ verbose: true });
        const m = moves[Math.floor(Math.random() * moves.length)];
        uci = m.from + m.to + (m.promotion ?? '');
      } else {
        uci = await engine.weakMove(fenBefore, skill, 3 + Math.floor(Math.random() * 4));
      }
      play(chess, uci);
      ply += 1;
      if (ply >= 12 && !chess.isGameOver()) {
        const { puzzle, evalHere } = await findPuzzle(engine, fenBefore, uci, chess.fen(), evalBeforeMove);
        if (puzzle) process.send?.(puzzle);
        evalBeforeMove = evalHere;
      } else {
        evalBeforeMove = 0;
      }
    }
  }
}

// ---------------------------------------------------------------- main

if (process.argv.includes('--worker')) {
  worker();
} else {
  const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
  const puzzles = new Map(existing.map((p) => [p.id, p]));
  const counts = { mateIn1: 0, mateIn2: 0, mateIn3: 0, advantage: 0, hangingPiece: 0 };
  for (const p of puzzles.values()) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  const started = Date.now();
  const children = [];
  const save = () => {
    const list = [...puzzles.values()].sort((a, b) => a.rating - b.rating);
    writeFileSync(OUT, JSON.stringify(list, null, 0).replace(/\},\{/g, '},\n{') + '\n');
  };
  const full = () => Object.entries(QUOTA).every(([k, share]) => counts[k] >= Math.round(share * COUNT));
  for (let i = 0; i < WORKERS; i++) {
    const child = fork(fileURLToPath(import.meta.url), ['--worker']);
    children.push(child);
    child.on('message', (p) => {
      if (puzzles.has(p.id) || counts[p.kind] >= Math.round(QUOTA[p.kind] * COUNT)) return;
      puzzles.set(p.id, p);
      counts[p.kind] += 1;
      save();
      const secs = Math.round((Date.now() - started) / 1000);
      console.log(`[${secs}s] ${puzzles.size}/${COUNT}  ${JSON.stringify(counts)}  +${p.kind} ${p.rating}`);
      if (full()) {
        for (const c of children) c.kill();
        console.log('Done.');
        process.exit(0);
      }
    });
  }
}
