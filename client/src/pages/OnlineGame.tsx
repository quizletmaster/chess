import type { Color, Move } from 'chess.js';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatRating } from '../../../shared/glicko2.js';
import { materialFromFen } from '../../../shared/material.js';
import { applyMove, clocksAt, colorOf, replay, type OnlineGame as Game } from '../../../shared/online.js';
import { describeOutcome } from '../../../shared/status.js';
import { CheckmateFx } from '../components/CheckmateFx';
import { ChessBoard, type MoveInput } from '../components/ChessBoard';
import { MoveList } from '../components/MoveList';
import { NavControls } from '../components/NavControls';
import { PlayerBar } from '../components/PlayerBar';
import { formatTimeControl, useTitle } from '../lib/format';
import { playGameEnd, playMove } from '../lib/sound';
import { useAuth } from '../lib/auth';
import { useOnline } from '../online/OnlineProvider';
import type { GameAction, Me } from '../online/transport';
import { DEFAULT_POSITION } from 'chess.js';

export function OnlineGame() {
  const { id = '' } = useParams();
  const online = useOnline();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [game, setGame] = useState<Game | null>(null);
  const [offset, setOffset] = useState(0);
  const [gone, setGone] = useState(false);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<'white' | 'black' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [mateFx, setMateFx] = useState<{ square: string; color: Color } | null>(null);
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const lastMoves = useRef(-1);
  const wasActive = useRef<boolean | null>(null);
  const flagging = useRef(false);
  const confirmed = useRef<Game | null>(null);

  const white = game?.white.name ?? '';
  const black = game?.black.name ?? '';
  useTitle(game ? `${white} vs ${black}` : 'Online game');

  useEffect(() => {
    if (!online) return;
    online.me().then(setMe);
    return online.watchGame(
      id,
      (g, o) => {
        confirmed.current = g;
        setGame((prev) => (prev && prev.version > g.version && prev.id === g.id ? prev : g));
        setOffset(o);
      },
      () => setGone(true),
    );
  }, [online, id]);

  const mySide: Color | null = game && me ? colorOf(game, me.id) : null;
  // Face the board from your side once both the game and who you are are known.
  useEffect(() => {
    if (game && me !== undefined && orientation === null) setOrientation(mySide === 'b' ? 'black' : 'white');
  }, [game, me, mySide, orientation]);

  const chess = useMemo(() => (game ? replay(game) : null), [game]);
  const history: Move[] = useMemo(() => chess?.history({ verbose: true }) ?? [], [chess]);

  // Sounds, checkmate animation and the result card follow the game's changes.
  useEffect(() => {
    if (!game || !chess) return;
    if (lastMoves.current >= 0 && game.moves.length > lastMoves.current) {
      const last = history[history.length - 1];
      playMove(!!last?.captured);
      setViewPly(null);
    }
    lastMoves.current = game.moves.length;
    const active = game.status === 'active';
    if (wasActive.current === true && !active) {
      // Ratings are updated once the game is saved.
      setTimeout(() => void refresh(), 1500);
      if (game.status === 'over' && game.result) {
        const outcome = mySide ? describeOutcome({ result: game.result, termination: game.termination! }, mySide).outcome : 'draw';
        if (game.termination === 'checkmate') {
          const [square] = chess.findPiece({ type: 'k', color: chess.turn() });
          setMateFx({ square, color: chess.turn() });
          setTimeout(() => playGameEnd(outcome), 650);
          setTimeout(() => setShowResult(true), 1700);
        } else {
          playGameEnd(outcome);
          setShowResult(true);
        }
      } else {
        setShowResult(true);
      }
    }
    if (wasActive.current === null && !active) setShowResult(false);
    wasActive.current = active;
  }, [game, chess, history, mySide, refresh]);

  // Clock display, and (for the artifact, which has no referee) claiming a flag.
  useEffect(() => {
    if (!game || game.status !== 'active' || !game.clock.running) return;
    const timer = setInterval(() => {
      tick();
      const c = clocksAt(game, Date.now() + offset);
      const runningLeft = game.clock.running === 'w' ? c.white : c.black;
      if (runningLeft <= 0 && online && mySide && !flagging.current) {
        flagging.current = true;
        online.act(game.id, { type: 'flag' }).finally(() => (flagging.current = false));
      }
    }, 100);
    return () => clearInterval(timer);
  }, [game, offset, online, mySide]);

  const act = useCallback(
    async (action: GameAction) => {
      if (!online || !game) return;
      setError(null);
      try {
        await online.act(game.id, action);
      } catch (err) {
        setError((err as Error).message);
        // Undo a move the referee didn't accept.
        if (action.type === 'move' && confirmed.current) setGame(confirmed.current);
      }
    },
    [online, game],
  );

  const onMove = useCallback(
    (input: MoveInput) => {
      if (!game || !mySide || !chess || chess.turn() !== mySide) return false;
      const uci = input.from + input.to + (input.promotion ?? '');
      try {
        // Show the move at once; the referee's copy follows.
        setGame(applyMove(game, mySide, uci, Date.now() + offset));
      } catch {
        return false;
      }
      void act({ type: 'move', uci });
      return true;
    },
    [game, mySide, chess, offset, act],
  );

  if (!online) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Connecting…</h1>
          <p className="muted">If this takes long, make sure you're logged in.</p>
        </div>
      </div>
    );
  }
  if (gone) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">This game isn't live</h1>
          <p className="muted" style={{ marginBottom: '1rem' }}>
            It may have finished. Finished games are in the players' histories.
          </p>
          <div className="game-actions">
            <Link to={`/game/${id}`} className="button">
              Open the saved game
            </Link>
            <Link to="/play/online" className="button button-primary">
              Find a new game
            </Link>
          </div>
        </div>
      </div>
    );
  }
  if (!game || !chess || !orientation) return <div className="page narrow muted">Setting up the board…</div>;

  const live = game.status === 'active';
  const livePly = history.length;
  const shownPly = viewPly ?? livePly;
  const fen = shownPly === 0 ? DEFAULT_POSITION : history[shownPly - 1].after;
  const material = materialFromFen(fen);
  const clocks = clocksAt(game, Date.now() + offset);
  const opponentSide: Color = mySide === 'b' ? 'w' : 'b';
  const outcome =
    game.status === 'over' && game.result
      ? describeOutcome({ result: game.result, termination: game.termination! }, mySide ?? 'w')
      : null;
  const myDiff = game.ratingDiff && mySide ? game.ratingDiff[mySide === 'w' ? 'white' : 'black'] : null;

  const bar = (color: Color) => {
    const p = color === 'w' ? game.white : game.black;
    return (
      <PlayerBar
        name={p.name}
        subtitle={formatRating(p.glicko)}
        avatar="user"
        captured={color === 'w' ? material.capturedByWhite : material.capturedByBlack}
        advantage={color === 'w' ? material.balance : -material.balance}
        timeMs={color === 'w' ? clocks.white : clocks.black}
        clockActive={live && game.clock.running === color}
      />
    );
  };
  const top: Color = orientation === 'white' ? 'b' : 'w';
  const bottom: Color = top === 'w' ? 'b' : 'w';
  const theyOfferDraw = live && game.drawOffer && game.drawOffer !== mySide;
  const iOfferDraw = live && game.drawOffer === mySide;

  return (
    <div className="game-layout">
      <section className="board-column">
        {bar(top)}
        <div className="board-stage">
          <ChessBoard
            id="live"
            fen={fen}
            orientation={orientation}
            movableColor={live && viewPly === null && mySide && chess.turn() === mySide ? mySide : null}
            lastMove={shownPly > 0 ? history[shownPly - 1] : null}
            onMove={onMove}
            overlay={
              mateFx && viewPly === null ? (
                <CheckmateFx boardId="live" kingSquare={mateFx.square} color={mateFx.color} orientation={orientation} />
              ) : null
            }
          />
          {showResult && !live && (
            <div className={`result-overlay result-${outcome?.outcome ?? 'draw'}`} role="dialog" aria-label="Game over">
              <button type="button" className="close-button" onClick={() => setShowResult(false)} aria-label="Close">
                ×
              </button>
              <h2>{game.status === 'aborted' ? 'Aborted' : mySide ? outcome?.title : 'Game over'}</h2>
              <p>
                {game.status === 'aborted' ? 'No result, no rating change.' : outcome?.reason}
                {myDiff !== null && (
                  <>
                    {' · '}
                    <span className={`rating-change ${myDiff >= 0 ? 'up' : 'down'}`}>
                      {myDiff >= 0 ? `+${myDiff}` : myDiff}
                    </span>
                  </>
                )}
              </p>
              <div className="result-actions">
                {mySide && (
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() =>
                      void online
                        .createChallenge({
                          timeControl: game.timeControl,
                          color: mySide === 'w' ? 'black' : 'white',
                          rated: game.rated,
                          to: mySide === 'w' ? game.black.id : game.white.id,
                        })
                        .then(() => setError('Rematch offered. Waiting for an answer…'))
                        .catch((err: Error) => setError(err.message))
                    }
                  >
                    Rematch
                  </button>
                )}
                {game.status === 'over' && (
                  <button type="button" className="button" onClick={() => navigate(`/game/${game.id}`, { state: { review: true } })}>
                    Review
                  </button>
                )}
              </div>
              <Link to="/play/online" className="small">
                Find a new opponent
              </Link>
            </div>
          )}
        </div>
        {bar(bottom)}
      </section>

      <aside className="side-panel">
        <div className="panel game-panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                {game.rated ? 'Rated' : 'Casual'} · {formatTimeControl(game.timeControl)}
              </div>
              <div className="muted small">
                {live
                  ? mySide
                    ? chess.turn() === mySide
                      ? 'Your move'
                      : `Waiting for ${mySide === 'w' ? black : white}`
                    : 'Watching'
                  : game.status === 'aborted'
                    ? 'Aborted'
                    : outcome?.reason}
              </div>
            </div>
            {live && <span className="live-dot">Live</span>}
          </div>

          {theyOfferDraw && (
            <div className="draw-offer">
              <span>{opponentSide === 'w' ? white : black} offers a draw</span>
              <div className="game-actions">
                <button type="button" className="button button-small button-primary" onClick={() => act({ type: 'draw-answer', accept: true })}>
                  Accept
                </button>
                <button type="button" className="button button-small" onClick={() => act({ type: 'draw-answer', accept: false })}>
                  Decline
                </button>
              </div>
            </div>
          )}

          <MoveList
            moves={history.map((m) => m.san)}
            currentPly={shownPly}
            onSelectPly={(p) => setViewPly(p >= livePly ? null : p)}
            whiteLabel={white}
            blackLabel={black}
          />
          <NavControls
            ply={shownPly}
            maxPly={livePly}
            onChange={(p) => setViewPly(p >= livePly ? null : Math.max(0, p))}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />

          {live && mySide && (
            <div className="game-actions">
              {game.moves.length < 2 ? (
                <button type="button" className="button" onClick={() => act({ type: 'abort' })}>
                  Abort
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={`button${confirmResign ? ' button-danger' : ''}`}
                    onClick={() => (confirmResign ? act({ type: 'resign' }) : setConfirmResign(true))}
                  >
                    {confirmResign ? 'Confirm resign' : 'Resign'}
                  </button>
                  <button type="button" className="button" disabled={!!iOfferDraw} onClick={() => act({ type: 'draw-offer' })}>
                    {iOfferDraw ? 'Draw offered' : 'Offer draw'}
                  </button>
                </>
              )}
            </div>
          )}
          {!live && (
            <div className="game-actions">
              <Link to="/play/online" className="button button-primary">
                New game
              </Link>
              {game.status === 'over' && (
                <button type="button" className="button" onClick={() => navigate(`/game/${game.id}`, { state: { review: true } })}>
                  Review
                </button>
              )}
            </div>
          )}
          {error && <p className="error-text small">{error}</p>}
        </div>
      </aside>
    </div>
  );
}
