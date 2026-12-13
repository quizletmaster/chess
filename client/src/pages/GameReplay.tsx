import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ChessBoard } from '../components/ChessBoard';
import { EvalBar } from '../components/EvalBar';
import { MoveList } from '../components/MoveList';
import { ReviewPanel } from '../components/ReviewPanel';
import { useGameReview } from '../engine/useReview';
import { NavControls } from '../components/NavControls';
import { PlayerBar } from '../components/PlayerBar';
import { materialFromFen } from '../../../shared/material.js';
import { terminationLabel } from '../../../shared/status.js';
import { IS_ARTIFACT } from '../config';
import { api, type GameDetail } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, formatTimeControl, sideName, useTitle } from '../lib/format';

const EMPTY: Move[] = [];

export function GameReplay() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const autoReview = !!(location.state as { review?: boolean } | null)?.review;
  const [loaded, setLoaded] = useState<{ game: GameDetail; moves: Move[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ply, setPly] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [copied, setCopied] = useState(false);
  const game = loaded?.game ?? null;
  const moves = loaded?.moves ?? EMPTY;
  const review = useGameReview(moves, autoReview);

  useTitle(game ? `${sideName(game, 'white')} vs ${sideName(game, 'black')}` : 'Game');

  useEffect(() => {
    let ignore = false;
    setLoaded(null);
    setError(null);
    api
      .getGame(id)
      .then(({ game }) => {
        if (ignore) return;
        const chess = new Chess();
        chess.loadPgn(game.pgn);
        const history = chess.history({ verbose: true });
        // Open on the final position.
        setLoaded({ game, moves: history });
        setPly(history.length);
      })
      .catch((err: Error) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
  }, [id]);

  // Show the board from the viewer's side if they played Black.
  const viewerIsBlack = !!user && !!game && game.black?.username === user.username;
  useEffect(() => {
    setOrientation(viewerIsBlack ? 'black' : 'white');
  }, [viewerIsBlack]);

  if (error) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Game not found</h1>
          <p className="muted">{error}</p>
          <Link to="/" className="button">
            Go home
          </Link>
        </div>
      </div>
    );
  }
  if (!game) return <div className="page narrow muted">Loading game…</div>;

  const fen = ply === 0 ? DEFAULT_POSITION : moves[ply - 1].after;
  // After a review, point at the best move in the position on the board.
  const bestUci = review.result?.best[ply];
  const bestArrow = bestUci
    ? [{ startSquare: bestUci.slice(0, 2), endSquare: bestUci.slice(2, 4), color: 'rgba(120, 175, 40, 0.8)' }]
    : undefined;
  const material = materialFromFen(fen);
  const bar = (side: 'white' | 'black') => {
    const color = side === 'white' ? 'w' : 'b';
    const isEngine = !game[side];
    return (
      <PlayerBar
        name={sideName(game, side)}
        avatar={isEngine ? 'engine' : 'user'}
        captured={color === 'w' ? material.capturedByWhite : material.capturedByBlack}
        advantage={color === 'w' ? material.balance : -material.balance}
        timeMs={null}
        clockActive={false}
      />
    );
  };

  function downloadPgn() {
    if (!game) return;
    const blob = new Blob([game.pgn], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `game-${game.id.slice(0, 8)}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyPgn() {
    if (!game) return;
    try {
      await navigator.clipboard.writeText(game.pgn);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be blocked; the download button still works.
    }
  }

  const resultText =
    game.result === '1/2-1/2' ? 'Draw' : game.result === '1-0' ? 'White won' : 'Black won';

  return (
    <div className="game-layout">
      <section className="board-column">
        {bar(orientation === 'white' ? 'black' : 'white')}
        <div className="board-with-eval">
          {review.result && <EvalBar score={review.result.scores[ply]} orientation={orientation} />}
          <div className="board-stage">
            <ChessBoard
              fen={fen}
              orientation={orientation}
              movableColor={null}
              lastMove={ply > 0 ? moves[ply - 1] : null}
              arrows={bestArrow}
            />
          </div>
        </div>
        {bar(orientation)}
      </section>
      <aside className="side-panel">
        <div className="panel game-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                {sideName(game, 'white')} vs {sideName(game, 'black')}
              </div>
              <div className="muted small">
                {formatTimeControl(game.timeControl)} · {formatDate(game.endedAt)}
              </div>
            </div>
          </div>
          <div className="result-line">
            <span className="result-score">{game.result.replace('1/2', '½').replace('1/2', '½')}</span>
            <span>
              {resultText} {game.result === '1/2-1/2' ? `· ${terminationLabel(game.termination)}` : `by ${terminationLabel(game.termination)}`}
            </span>
          </div>
          <ReviewPanel
            moves={moves}
            ply={ply}
            onSelectPly={(p) => setPly(Math.max(0, Math.min(moves.length, p)))}
            running={review.running}
            progress={review.progress}
            result={review.result}
            engineStatus={review.engineStatus}
            onStart={review.start}
            whiteName={sideName(game, 'white')}
            blackName={sideName(game, 'black')}
          />
          <MoveList
            moves={moves.map((m) => m.san)}
            currentPly={ply}
            onSelectPly={setPly}
            marks={review.result?.review.marks}
          />
          <NavControls
            ply={ply}
            maxPly={moves.length}
            onChange={(p) => setPly(Math.max(0, Math.min(moves.length, p)))}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />
          <div className="game-actions">
            {!IS_ARTIFACT && (
              <button type="button" className="button" onClick={downloadPgn}>
                Download PGN
              </button>
            )}
            <button type="button" className="button button-ghost" onClick={copyPgn}>
              {copied ? 'Copied!' : 'Copy PGN'}
            </button>
          </div>
          <div className="game-actions">
            <button
              type="button"
              className="button"
              onClick={() => navigate('/analysis', { state: { pgn: game.pgn, ply } })}
            >
              Open in analysis board
            </button>
            <Link to="/play/computer" className="button button-primary">
              Play again
            </Link>
          </div>
        </div>
      </aside>
    </div>
  );
}
