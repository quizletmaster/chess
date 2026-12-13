import { Chess, DEFAULT_POSITION, type Color, type Move } from 'chess.js';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CheckmateFx } from '../components/CheckmateFx';
import { ChessBoard, type MoveInput } from '../components/ChessBoard';
import { MoveList } from '../components/MoveList';
import { NavControls } from '../components/NavControls';
import { PlayerBar } from '../components/PlayerBar';
import { ENGINE_LEVELS, getLevel } from '../engine/levels';
import { StockfishEngine, loadEngine, parseUciMove } from '../engine/stockfish';
import { ENGINE_BASE, IS_ARTIFACT } from '../config';
import {
  TIME_CONTROLS,
  createClock,
  flaggedSide,
  pauseClock,
  pressClock,
  remaining,
  startClock,
  type ClockState,
} from '../../../shared/clock.js';
import { materialFromFen } from '../../../shared/material.js';
import { describeOutcome, detectGameOver, resignResult, timeoutResult, type GameOver } from '../../../shared/status.js';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { playGameEnd, playMove } from '../lib/sound';
import { formatTimeControl, useTitle } from '../lib/format';

type ColorChoice = 'white' | 'black' | 'random';
type Settings = { colorChoice: ColorChoice; level: number; timeControlId: string };
type Phase = 'setup' | 'playing' | 'over';
type SaveState =
  | { status: 'idle' | 'saving' | 'aborted' | 'guest' }
  | { status: 'saved'; id: string }
  | { status: 'error'; error: string };

const SETTINGS_KEY = 'knightly.computerSettings';
const DEFAULT_SETTINGS: Settings = { colorChoice: 'white', level: 3, timeControlId: 'none' };

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    // Storage can be unavailable (private mode etc.); fall back to defaults.
  }
  return DEFAULT_SETTINGS;
}

function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function PlayComputer() {
  useTitle('Play vs Computer');
  const { user } = useAuth();
  const navigate = useNavigate();
  const userRef = useRef(user);
  userRef.current = user;

  // ---- Engine ----
  const engineRef = useRef<StockfishEngine | null>(null);
  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let cancelled = false;
    let engine: StockfishEngine | null = null;
    loadEngine(ENGINE_BASE).then(
      (e) => {
        if (cancelled) {
          e.terminate();
          return;
        }
        engine = e;
        engineRef.current = e;
        setEngineStatus('ready');
      },
      () => !cancelled && setEngineStatus('error'),
    );
    return () => {
      cancelled = true;
      engine?.terminate();
      engineRef.current = null;
    };
  }, []);

  // ---- Settings ----
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });
  };

  // ---- Game state ----
  // The live game lives in refs so engine callbacks and timers always see the latest values;
  // React state mirrors what the screen needs.
  const chessRef = useRef(new Chess());
  const gameIdRef = useRef(0);
  const phaseRef = useRef<Phase>('setup');
  const clockRef = useRef<ClockState | null>(null);
  const activeRef = useRef<{ playerColor: Color; level: number; timeControlId: string }>({
    playerColor: 'w',
    level: 3,
    timeControlId: 'none',
  });

  const [phase, setPhaseState] = useState<Phase>('setup');
  const [history, setHistory] = useState<Move[]>([]);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<'white' | 'black'>(
    settings.colorChoice === 'black' ? 'black' : 'white',
  );
  const [gameOver, setGameOver] = useState<GameOver | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' });
  const [thinking, setThinking] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [mateFx, setMateFx] = useState<{ kingSquare: string; color: Color } | null>(null);
  const fxTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearFxTimers = () => {
    fxTimers.current.forEach(clearTimeout);
    fxTimers.current = [];
  };
  const [, rerender] = useReducer((x: number) => x + 1, 0);

  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };

  const saveFinishedGame = useCallback((over: GameOver) => {
    const chess = chessRef.current;
    const active = activeRef.current;
    if (chess.history().length < 2) {
      setSaveState({ status: 'aborted' });
      return;
    }
    if (!userRef.current) {
      setSaveState({ status: 'guest' });
      return;
    }
    setSaveState({ status: 'saving' });
    api
      .saveGame({
        pgn: chess.pgn(),
        playerColor: active.playerColor === 'w' ? 'white' : 'black',
        engineLevel: active.level,
        result: over.result,
        termination: over.termination,
        timeControl: active.timeControlId,
      })
      .then(({ id }) => setSaveState({ status: 'saved', id }))
      .catch((err: Error) => setSaveState({ status: 'error', error: err.message }));
  }, []);

  const finish = useCallback(
    (over: GameOver) => {
      if (phaseRef.current !== 'playing') return;
      setPhase('over');
      if (clockRef.current) clockRef.current = pauseClock(clockRef.current, performance.now());
      engineRef.current?.stop();
      setThinking(false);
      setConfirmResign(false);
      setGameOver(over);
      saveFinishedGame(over);
      const { outcome } = describeOutcome(over, activeRef.current.playerColor);
      clearFxTimers();
      if (over.termination === 'checkmate') {
        // Let the king topple before the result card covers the board.
        const chess = chessRef.current;
        const [kingSquare] = chess.findPiece({ type: 'k', color: chess.turn() });
        setMateFx({ kingSquare, color: chess.turn() });
        fxTimers.current.push(
          setTimeout(() => playGameEnd(outcome), 650),
          setTimeout(() => setShowResult(true), 1700),
        );
      } else {
        playGameEnd(outcome);
        setShowResult(true);
      }
    },
    [saveFinishedGame],
  );

  const applyMove = useCallback(
    (input: MoveInput): boolean => {
      if (phaseRef.current !== 'playing') return false;
      const chess = chessRef.current;
      let played: Move;
      try {
        played = chess.move(input);
      } catch {
        return false;
      }
      playMove(!!played.captured);
      const now = performance.now();
      if (clockRef.current) {
        // The clock starts once White has moved, like on most chess sites.
        clockRef.current =
          chess.history().length === 1 ? startClock(clockRef.current, 'b', now) : pressClock(clockRef.current, now);
      }
      setHistory(chess.history({ verbose: true }));
      setViewPly(null);
      const over = detectGameOver(chess);
      if (over) finish(over);
      return true;
    },
    [finish],
  );

  function startGame(s: Settings) {
    const playerColor: Color =
      s.colorChoice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : s.colorChoice === 'white' ? 'w' : 'b';
    gameIdRef.current += 1;
    chessRef.current = new Chess();
    activeRef.current = { playerColor, level: s.level, timeControlId: s.timeControlId };
    const tc = TIME_CONTROLS.find((t) => t.id === s.timeControlId);
    clockRef.current = tc ? createClock(tc.minutes, tc.increment) : null;

    engineRef.current?.stop();
    engineRef.current?.newGame();
    setOrientation(playerColor === 'w' ? 'white' : 'black');
    setHistory([]);
    setViewPly(null);
    setGameOver(null);
    setShowResult(false);
    setSaveState({ status: 'idle' });
    setConfirmResign(false);
    setThinking(false);
    setEngineError(null);
    setMateFx(null);
    clearFxTimers();
    setPhase('playing');
  }

  function backToSetup() {
    gameIdRef.current += 1;
    engineRef.current?.stop();
    chessRef.current = new Chess();
    clockRef.current = null;
    setHistory([]);
    setViewPly(null);
    setGameOver(null);
    setShowResult(false);
    setThinking(false);
    setMateFx(null);
    clearFxTimers();
    setOrientation(settings.colorChoice === 'black' ? 'black' : 'white');
    setPhase('setup');
  }

  function resign() {
    if (!confirmResign) {
      setConfirmResign(true);
      return;
    }
    finish(resignResult(activeRef.current.playerColor));
  }

  // ---- Engine's turn ----
  useEffect(() => {
    if (phase !== 'playing') return;
    const chess = chessRef.current;
    const { playerColor, level } = activeRef.current;
    if (chess.turn() === playerColor || chess.isGameOver()) return;
    const engine = engineRef.current;
    if (!engine) return;

    let cancelled = false;
    const gameId = gameIdRef.current;
    const fen = chess.fen();
    const engineColor = chess.turn();
    const config = getLevel(level);
    const startedAt = performance.now();
    setThinking(true);

    (async () => {
      let move: MoveInput;
      const legal = chess.moves({ verbose: true });
      if (Math.random() < config.randomMoveChance) {
        // Lower levels sometimes play a random move, which makes them beatable and human-like.
        const m = legal[Math.floor(Math.random() * legal.length)];
        move = { from: m.from, to: m.to, promotion: m.promotion };
      } else {
        let movetimeMs = config.movetimeMs;
        const clock = clockRef.current;
        if (clock) movetimeMs = Math.min(movetimeMs, Math.max(50, remaining(clock, engineColor, performance.now()) / 30));
        move = parseUciMove(await engine.bestMove(fen, { skill: config.skill, depth: config.depth, movetimeMs }));
      }
      // Don't reply instantly - it feels unnatural.
      const minDelay = clockRef.current ? 250 : 450;
      const elapsed = performance.now() - startedAt;
      if (elapsed < minDelay) await sleep(minDelay - elapsed);

      if (cancelled || gameId !== gameIdRef.current || chessRef.current.fen() !== fen) return;
      setThinking(false);
      applyMove(move);
    })().catch((err: Error) => {
      if (cancelled || gameId !== gameIdRef.current) return;
      setThinking(false);
      setEngineError(err.message);
    });

    return () => {
      cancelled = true;
    };
  }, [phase, history.length, applyMove]);

  // ---- Clock ticking & flag detection ----
  useEffect(() => {
    if (phase !== 'playing' || !clockRef.current) return;
    const id = setInterval(() => {
      const clock = clockRef.current;
      if (!clock) return;
      const flagged = flaggedSide(clock, performance.now());
      if (flagged) finish(timeoutResult(chessRef.current, flagged));
      rerender();
    }, 100);
    return () => clearInterval(id);
  }, [phase, finish]);

  // ---- What to show ----
  const livePly = history.length;
  const shownPly = viewPly ?? livePly;
  const shownFen = shownPly === 0 ? DEFAULT_POSITION : history[shownPly - 1].after;
  const lastMove = shownPly > 0 ? history[shownPly - 1] : null;
  const isLive = viewPly === null;
  const active = activeRef.current;
  const playerColor = phase === 'setup' ? (settings.colorChoice === 'black' ? 'b' : 'w') : active.playerColor;
  const movableColor = phase === 'playing' && isLive ? active.playerColor : null;
  const material = materialFromFen(shownFen);
  const now = performance.now();
  const clock = clockRef.current;
  const levelConfig = getLevel(phase === 'setup' ? settings.level : active.level);

  const bar = (color: Color) => {
    const isPlayer = color === playerColor;
    return (
      <PlayerBar
        name={isPlayer ? (user?.username ?? 'You') : 'Stockfish'}
        subtitle={isPlayer ? (user ? undefined : 'guest') : `Level ${levelConfig.level} · ${levelConfig.approxRating}`}
        avatar={isPlayer ? 'user' : 'engine'}
        captured={color === 'w' ? material.capturedByWhite : material.capturedByBlack}
        advantage={color === 'w' ? material.balance : -material.balance}
        timeMs={clock ? remaining(clock, color, now) : null}
        clockActive={clock?.running === color}
        thinking={!isPlayer && thinking}
      />
    );
  };
  function reviewGame() {
    if (saveState.status === 'saved') navigate(`/game/${saveState.id}`, { state: { review: true } });
    else navigate('/analysis', { state: { pgn: chessRef.current.pgn() } });
  }

  const topColor: Color = orientation === 'white' ? 'b' : 'w';
  const bottomColor: Color = topColor === 'w' ? 'b' : 'w';
  const outcome = gameOver ? describeOutcome(gameOver, active.playerColor) : null;

  return (
    <div className="game-layout">
      <section className="board-column">
        {bar(topColor)}
        <div className="board-stage">
          <ChessBoard
            fen={phase === 'setup' ? DEFAULT_POSITION : shownFen}
            orientation={orientation}
            movableColor={movableColor}
            lastMove={lastMove}
            onMove={applyMove}
            overlay={
              mateFx && isLive ? (
                <CheckmateFx boardId="board" kingSquare={mateFx.kingSquare} color={mateFx.color} orientation={orientation} />
              ) : null
            }
          />
          {outcome && showResult && (
            <div className={`result-overlay result-${outcome.outcome}`} role="dialog" aria-label="Game over">
              <button type="button" className="close-button" onClick={() => setShowResult(false)} aria-label="Close">
                ×
              </button>
              <h2>{outcome.title}</h2>
              <p>{outcome.reason}</p>
              <div className="result-actions">
                <button type="button" className="button button-primary" onClick={() => startGame(settings)}>
                  Rematch
                </button>
                <button type="button" className="button" onClick={reviewGame}>
                  Review
                </button>
              </div>
              <SaveStatus state={saveState} />
            </div>
          )}
        </div>
        {bar(bottomColor)}
      </section>

      <aside className="side-panel">
        {phase === 'setup' ? (
          <SetupPanel
            settings={settings}
            onChange={(patch) => {
              updateSettings(patch);
              if (patch.colorChoice) setOrientation(patch.colorChoice === 'black' ? 'black' : 'white');
            }}
            onStart={() => startGame(settings)}
            engineStatus={engineStatus}
            loggedIn={!!user}
          />
        ) : (
          <div className="panel game-panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">vs Stockfish · Level {active.level}</div>
                <div className="muted small">
                  {getLevel(active.level).name} · {formatTimeControl(active.timeControlId)}
                </div>
              </div>
            </div>

            <MoveList moves={history.map((m) => m.san)} currentPly={shownPly} onSelectPly={(p) => setViewPly(p >= livePly ? null : p)} />

            <NavControls
              ply={shownPly}
              maxPly={livePly}
              onChange={(p) => setViewPly(p >= livePly ? null : Math.max(0, p))}
              onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            />

            {engineError && <p className="error-text">{engineError}</p>}

            {phase === 'playing' ? (
              <div className="game-actions">
                {livePly < 2 ? (
                  <button type="button" className="button" onClick={backToSetup}>
                    Abort
                  </button>
                ) : (
                  <button type="button" className={`button${confirmResign ? ' button-danger' : ''}`} onClick={resign}>
                    {confirmResign ? 'Confirm resign' : 'Resign'}
                  </button>
                )}
                {confirmResign && (
                  <button type="button" className="button button-ghost" onClick={() => setConfirmResign(false)}>
                    Keep playing
                  </button>
                )}
              </div>
            ) : (
              outcome && (
                <div className={`result-summary result-${outcome.outcome}`}>
                  <strong>{outcome.title}</strong> <span className="muted">{outcome.reason}</span>
                  <SaveStatus state={saveState} />
                  <div className="game-actions">
                    <button type="button" className="button button-primary" onClick={() => startGame(settings)}>
                      Rematch
                    </button>
                    <button type="button" className="button" onClick={reviewGame}>
                      Review game
                    </button>
                    <button type="button" className="button button-ghost" onClick={backToSetup}>
                      New game
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function SaveStatus({ state }: { state: SaveState }) {
  switch (state.status) {
    case 'saving':
      return <p className="save-status muted">Saving game…</p>;
    case 'saved':
      return (
        <p className="save-status">
          Saved to your history · <Link to={`/game/${state.id}`}>View game</Link>
        </p>
      );
    case 'guest':
      return IS_ARTIFACT ? (
        <p className="save-status muted">Games are saved when you're signed in to Claude.</p>
      ) : (
        <p className="save-status muted">
          <Link to="/signup">Sign up</Link> or <Link to="/login">log in</Link> to save your games.
        </p>
      );
    case 'aborted':
      return <p className="save-status muted">Game too short to save.</p>;
    case 'error':
      return <p className="save-status error-text">Couldn't save the game: {state.error}</p>;
    default:
      return null;
  }
}

function SetupPanel({
  settings,
  onChange,
  onStart,
  engineStatus,
  loggedIn,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onStart: () => void;
  engineStatus: 'loading' | 'ready' | 'error';
  loggedIn: boolean;
}) {
  return (
    <div className="panel setup-panel">
      <h1 className="panel-title large">Play vs Computer</h1>

      <div className="field-label">Difficulty</div>
      <div className="level-grid">
        {ENGINE_LEVELS.map((l) => (
          <button
            key={l.level}
            type="button"
            className="level-option"
            data-selected={settings.level === l.level}
            onClick={() => onChange({ level: l.level })}
          >
            <span className="level-number">{l.level}</span>
            <span className="level-name">{l.name}</span>
            <span className="level-rating">{l.approxRating}</span>
          </button>
        ))}
      </div>

      <div className="field-label">Play as</div>
      <div className="segmented">
        {(['white', 'random', 'black'] as const).map((c) => (
          <button
            key={c}
            type="button"
            data-selected={settings.colorChoice === c}
            onClick={() => onChange({ colorChoice: c })}
            aria-label={`Play as ${c}`}
          >
            <span className={`color-swatch swatch-${c}`} />
            {c === 'random' ? 'Random' : c === 'white' ? 'White' : 'Black'}
          </button>
        ))}
      </div>

      <div className="field-label">Time control</div>
      <div className="time-grid">
        <button type="button" data-selected={settings.timeControlId === 'none'} onClick={() => onChange({ timeControlId: 'none' })}>
          No clock
        </button>
        {TIME_CONTROLS.map((tc) => (
          <button key={tc.id} type="button" data-selected={settings.timeControlId === tc.id} onClick={() => onChange({ timeControlId: tc.id })}>
            <span>{tc.label}</span>
            <span className="time-kind">{tc.kind}</span>
          </button>
        ))}
      </div>

      <button type="button" className="button button-primary button-large" onClick={onStart} disabled={engineStatus !== 'ready'}>
        {engineStatus === 'loading' ? 'Loading engine…' : 'Play'}
      </button>
      {engineStatus === 'error' && (
        <p className="error-text">The chess engine couldn't load. Try refreshing the page.</p>
      )}
      {!loggedIn && !IS_ARTIFACT && (
        <p className="muted small center">
          <Link to="/login">Log in</Link> to save your games and see your stats.
        </p>
      )}
    </div>
  );
}
