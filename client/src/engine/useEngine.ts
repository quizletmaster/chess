import { Chess } from 'chess.js';
import { useEffect, useState } from 'react';
import { ENGINE_BASE } from '../config';
import { loadEngine, type EngineLine, type StockfishEngine } from './stockfish';

/** Starts a Stockfish worker for this component (when `enabled`) and stops it on unmount. */
export function useEngine(enabled = true) {
  const [engine, setEngine] = useState<StockfishEngine | null>(null);
  const [status, setStatus] = useState<'off' | 'loading' | 'ready' | 'error'>(enabled ? 'loading' : 'off');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let started: StockfishEngine | null = null;
    setStatus('loading');
    loadEngine(ENGINE_BASE).then(
      (e) => {
        if (cancelled) {
          e.terminate();
          return;
        }
        started = e;
        setEngine(e);
        setStatus('ready');
      },
      () => !cancelled && setStatus('error'),
    );
    return () => {
      cancelled = true;
      started?.terminate();
      setEngine(null);
    };
  }, [enabled]);

  return { engine, status };
}

/** Live, deepening analysis of `fen` (restarts whenever the position changes). */
export function useLiveAnalysis(engine: StockfishEngine | null, fen: string, enabled: boolean, multipv = 3) {
  const [lines, setLines] = useState<EngineLine[]>([]);
  useEffect(() => {
    setLines([]);
    if (!engine || !enabled || new Chess(fen).isGameOver()) return;
    let active = true;
    engine.stop();
    engine
      .analyse(fen, { depth: 22, multipv }, (ls) => active && setLines(ls))
      .then((ls) => active && setLines(ls))
      .catch(() => {});
    return () => {
      active = false;
      engine.stop();
    };
  }, [engine, fen, enabled, multipv]);
  return lines;
}

/** A principal variation in SAN with move numbers, e.g. "12. Nf3 Bg4 13. h3". */
export function pvToSan(fen: string, pv: string[], max = 10): string {
  const chess = new Chess(fen);
  const parts: string[] = [];
  for (const uci of pv.slice(0, max)) {
    const moveNo = Number(chess.fen().split(' ')[5]);
    const white = chess.turn() === 'w';
    let san: string;
    try {
      san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
    } catch {
      break;
    }
    if (white) parts.push(`${moveNo}. ${san}`);
    else parts.push(parts.length === 0 ? `${moveNo}... ${san}` : san);
  }
  return parts.join(' ');
}
