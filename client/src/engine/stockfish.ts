/**
 * Talks to Stockfish (compiled to WebAssembly) running in a Web Worker, using
 * the UCI text protocol. The engine files are copied to /public/stockfish by
 * scripts/copy-stockfish.mjs.
 */
export type SearchOptions = {
  skill: number;
  depth: number;
  movetimeMs: number;
};

type Listener = (line: string) => void;

export class StockfishEngine {
  private worker: Worker;
  private listeners = new Set<Listener>();
  private queue: Promise<unknown> = Promise.resolve();
  readonly ready: Promise<void>;

  constructor(url = '/stockfish/stockfish.js') {
    this.worker = new Worker(url);
    this.worker.onmessage = (event: MessageEvent) => {
      const line = String(event.data);
      for (const listener of [...this.listeners]) listener(line);
    };
    const failed = new Promise<never>((_, reject) => {
      this.worker.onerror = () => reject(new Error('The chess engine failed to load.'));
    });
    const handshake = (async () => {
      this.send('uci');
      await this.waitFor((line) => line === 'uciok');
      this.send('isready');
      await this.waitFor((line) => line === 'readyok');
    })();
    this.ready = Promise.race([handshake, failed]);
    // Avoid unhandled-rejection noise; callers see the error when they await `ready`.
    this.ready.catch(() => {});
  }

  private send(command: string) {
    this.worker.postMessage(command);
  }

  private waitFor(match: (line: string) => boolean, timeoutMs = 60_000): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error('The chess engine did not respond.'));
      }, timeoutMs);
      const listener: Listener = (line) => {
        if (!match(line)) return;
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(line);
      };
      this.listeners.add(listener);
    });
  }

  /** Tells the engine a new game is starting (clears its hash table). */
  newGame() {
    this.queue = this.queue.then(async () => {
      await this.ready;
      this.send('ucinewgame');
      this.send('isready');
      await this.waitFor((line) => line === 'readyok');
    });
    this.queue.catch(() => {});
  }

  /**
   * Returns the engine's move in UCI notation, e.g. "e2e4" or "e7e8q".
   * Searches are queued so only one runs at a time.
   */
  bestMove(fen: string, { skill, depth, movetimeMs }: SearchOptions): Promise<string> {
    const run = async () => {
      await this.ready;
      this.send(`setoption name Skill Level value ${skill}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth} movetime ${Math.max(10, Math.round(movetimeMs))}`);
      const line = await this.waitFor((l) => l.startsWith('bestmove'));
      const move = line.split(' ')[1];
      if (!move || move === '(none)') throw new Error('The engine has no move in this position.');
      return move;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Ends the current search early (the pending bestMove resolves with the best move so far). */
  stop() {
    this.send('stop');
  }

  terminate() {
    this.listeners.clear();
    this.worker.terminate();
  }
}

/**
 * Starts the WebAssembly engine. If it can't start (for example where a page's
 * security policy blocks WebAssembly), falls back to the slower pure-JavaScript build.
 */
export async function loadEngine(base: string): Promise<StockfishEngine> {
  const attempt = async (file: string) => {
    const engine = new StockfishEngine(`${base}${file}`);
    try {
      await Promise.race([
        engine.ready,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Engine start timed out')), 15_000)),
      ]);
      return engine;
    } catch (err) {
      engine.terminate();
      throw err;
    }
  };
  if (canCompileWasm()) {
    try {
      return await attempt('stockfish.js');
    } catch {
      // fall through to the JavaScript build
    }
  }
  return attempt('stockfish-asm.js');
}

/** Compiles an empty WebAssembly module: fails at once where a security policy blocks WebAssembly. */
function canCompileWasm(): boolean {
  try {
    new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
    return true;
  } catch {
    return false;
  }
}

/** "e7e8q" -> { from: 'e7', to: 'e8', promotion: 'q' } */
export function parseUciMove(uci: string) {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  };
}
