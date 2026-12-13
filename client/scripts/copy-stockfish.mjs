// Copies the Stockfish WASM engine (lite, single-threaded) from node_modules
// into public/stockfish so the browser can load it as a Web Worker.
// Runs automatically on install, dev and build.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'public', 'stockfish');

let pkgDir;
try {
  const require = createRequire(import.meta.url);
  pkgDir = path.dirname(require.resolve('stockfish/package.json'));
} catch {
  console.warn('[copy-stockfish] stockfish package not installed yet, skipping.');
  process.exit(0);
}

const binDir = path.join(pkgDir, 'bin');
const files = readdirSync(binDir);
const js = files.find((f) => /-lite-single\.js$/.test(f));
const wasm = files.find((f) => /-lite-single\.wasm$/.test(f));
if (!js || !wasm) {
  console.error('[copy-stockfish] Could not find the lite single-threaded engine in', binDir);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
// The engine looks for a .wasm file with the same name as its .js file.
copyFileSync(path.join(binDir, js), path.join(outDir, 'stockfish.js'));
copyFileSync(path.join(binDir, wasm), path.join(outDir, 'stockfish.wasm'));
// Pure-JavaScript fallback for pages that block WebAssembly.
const asm = files.find((f) => /-asm\.js$/.test(f));
if (asm) copyFileSync(path.join(binDir, asm), path.join(outDir, 'stockfish-asm.js'));
const license = path.join(pkgDir, 'Copying.txt');
if (existsSync(license)) copyFileSync(license, path.join(outDir, 'COPYING.txt'));
console.log(`[copy-stockfish] ${js} -> public/stockfish/stockfish.js`);
