import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { ChessBoard, type MoveInput } from '../components/ChessBoard';
import { EvalBar } from '../components/EvalBar';
import { MoveList } from '../components/MoveList';
import { NavControls } from '../components/NavControls';
import { pvToSan, useEngine, useLiveAnalysis } from '../engine/useEngine';
import { useTitle } from '../lib/format';
import { playMove } from '../lib/sound';
import { formatScore, type Score } from '../../../shared/review.js';

type IncomingState = { pgn?: string; fen?: string; ply?: number } | null;

function loadFrom(state: IncomingState): { startFen: string; moves: Move[]; ply: number } {
  try {
    if (state?.pgn) {
      const c = new Chess();
      c.loadPgn(state.pgn);
      const moves = c.history({ verbose: true });
      return { startFen: moves[0]?.before ?? DEFAULT_POSITION, moves, ply: state.ply ?? moves.length };
    }
    if (state?.fen) {
      new Chess(state.fen);
      return { startFen: state.fen, moves: [], ply: 0 };
    }
  } catch {
    // fall through to the start position
  }
  return { startFen: DEFAULT_POSITION, moves: [], ply: 0 };
}

export function Analysis() {
  useTitle('Analysis board');
  const location = useLocation();
  const initial = useMemo(() => loadFrom(location.state as IncomingState), [location.state]);
  const [startFen, setStartFen] = useState(initial.startFen);
  const [moves, setMoves] = useState<Move[]>(initial.moves);
  const [ply, setPly] = useState(initial.ply);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [engineOn, setEngineOn] = useState(true);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const fen = ply === 0 ? startFen : moves[ply - 1].after;
  const position = useMemo(() => new Chess(fen), [fen]);
  const { engine, status } = useEngine(engineOn);
  const lines = useLiveAnalysis(engine, fen, engineOn, 3);
  const top = lines[0];
  const score: Score | null = position.isCheckmate()
    ? { cp: null, mate: position.turn() === 'w' ? -1 : 1 }
    : position.isDraw() || position.isStalemate()
      ? { cp: 0, mate: null }
      : top
        ? { cp: top.cp, mate: top.mate }
        : null;

  const onMove = useCallback(
    (input: MoveInput) => {
      const c = new Chess(fen);
      let m: Move;
      try {
        m = c.move(input);
      } catch {
        return false;
      }
      playMove(!!m.captured);
      // Playing a move from an earlier position replaces what came after.
      setMoves((prev) => [...prev.slice(0, ply), m]);
      setPly(ply + 1);
      return true;
    },
    [fen, ply],
  );

  function importPosition() {
    const text = importText.trim();
    if (!text) return;
    try {
      if (/^([rnbqkpRNBQKP1-8]+\/){7}[rnbqkpRNBQKP1-8]+\s+[wb]/.test(text)) {
        new Chess(text);
        setStartFen(text);
        setMoves([]);
        setPly(0);
      } else {
        const c = new Chess();
        c.loadPgn(text);
        const hist = c.history({ verbose: true });
        setStartFen(hist[0]?.before ?? DEFAULT_POSITION);
        setMoves(hist);
        setPly(hist.length);
      }
      setImportError(null);
      setImportText('');
    } catch {
      setImportError("That isn't a FEN or PGN I can read.");
    }
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  }

  const pgn = useMemo(() => {
    const c = new Chess(startFen);
    for (const m of moves) c.move(m.san);
    return c.pgn();
  }, [startFen, moves]);

  const arrows = engineOn
    ? lines.slice(0, 2).map((l, i) => ({
        startSquare: l.pv[0].slice(0, 2),
        endSquare: l.pv[0].slice(2, 4),
        color: i === 0 ? 'rgba(120, 175, 40, 0.85)' : 'rgba(120, 175, 40, 0.35)',
      }))
    : [];

  const status_text = position.isCheckmate()
    ? 'Checkmate'
    : position.isStalemate()
      ? 'Stalemate'
      : position.isDraw()
        ? 'Draw'
        : `${position.turn() === 'w' ? 'White' : 'Black'} to move`;

  return (
    <div className="game-layout">
      <section className="board-column">
        <div className="board-with-eval">
          {engineOn && <EvalBar score={score} orientation={orientation} />}
          <div className="board-stage">
            <ChessBoard
              id="analysis"
              fen={fen}
              orientation={orientation}
              movableColor={position.isGameOver() ? null : position.turn()}
              lastMove={ply > 0 ? moves[ply - 1] : null}
              onMove={onMove}
              arrows={arrows}
            />
          </div>
        </div>
      </section>

      <aside className="side-panel">
        <div className="panel game-panel">
          <div className="panel-header">
            <div>
              <h1 className="panel-title">Analysis board</h1>
              <div className="muted small">{status_text}. Move pieces for both sides.</div>
            </div>
            <label className="switch">
              <input type="checkbox" checked={engineOn} onChange={(e) => setEngineOn(e.target.checked)} />
              <span>Engine</span>
            </label>
          </div>

          {engineOn && (
            <div className="engine-lines" aria-live="polite">
              {status === 'loading' && <p className="muted small">Starting Stockfish…</p>}
              {status === 'error' && <p className="error-text">The engine couldn't start.</p>}
              {status === 'ready' && lines.length === 0 && !position.isGameOver() && (
                <p className="muted small">Thinking…</p>
              )}
              {lines.map((l, i) => (
                <div className="engine-line" key={i}>
                  <span className="engine-score">{formatScore({ cp: l.cp, mate: l.mate })}</span>
                  <span className="engine-pv">{pvToSan(fen, l.pv, 9)}</span>
                </div>
              ))}
              {top && <p className="muted small">Depth {top.depth}</p>}
            </div>
          )}

          <MoveList moves={moves.map((m) => m.san)} currentPly={ply} onSelectPly={setPly} />
          <NavControls
            ply={ply}
            maxPly={moves.length}
            onChange={(p) => setPly(Math.max(0, Math.min(moves.length, p)))}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />
          <div className="game-actions">
            <button type="button" className="button" onClick={() => copy('pgn', pgn)}>
              {copied === 'pgn' ? 'Copied!' : 'Copy PGN'}
            </button>
            <button type="button" className="button" onClick={() => copy('fen', fen)}>
              {copied === 'fen' ? 'Copied!' : 'Copy FEN'}
            </button>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => {
                setStartFen(DEFAULT_POSITION);
                setMoves([]);
                setPly(0);
              }}
            >
              Reset
            </button>
          </div>
          <form
            className="import-form"
            onSubmit={(e) => {
              e.preventDefault();
              importPosition();
            }}
          >
            <label htmlFor="import">Paste a FEN or PGN</label>
            <div className="inline-form">
              <input
                id="import"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="rnbqkbnr/pppppppp/8/8/4P3/… or 1. e4 e5 2. Nf3"
              />
              <button type="submit" className="button">
                Load
              </button>
            </div>
            {importError && <p className="error-text small">{importError}</p>}
          </form>
        </div>
      </aside>
    </div>
  );
}
