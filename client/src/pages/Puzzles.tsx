import { Chess, DEFAULT_POSITION } from 'chess.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CheckmateFx } from '../components/CheckmateFx';
import { ChessBoard, type MoveInput } from '../components/ChessBoard';
import { IS_ARTIFACT } from '../config';
import type { PuzzleProfile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';
import { loadPuzzleProfile, recordPuzzleAttempt } from '../lib/puzzleStore';
import { playGameEnd, playMove, playWrong } from '../lib/sound';
import { isProvisional } from '../../../shared/glicko2.js';
import { KIND_LABEL, isCorrectMove, pickPuzzle, solverColor, type Puzzle } from '../../../shared/puzzles.js';

type Phase = 'loading' | 'intro' | 'play' | 'wrong' | 'solved' | 'revealed';
const toMove = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

export function Puzzles() {
  useTitle('Puzzles');
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const signedIn = !!user;

  const [profile, setProfile] = useState<PuzzleProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [fen, setFen] = useState('');
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [result, setResult] = useState<{ change: number; counted: boolean; solved: boolean } | null>(null);
  const [streak, setStreak] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [mated, setMated] = useState<{ square: string; color: 'w' | 'b' } | null>(null);

  // Live puzzle state for callbacks and timers.
  const stepRef = useRef(1);
  const solverMoves = useRef<string[]>([]);
  const recorded = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (loading) return;
    loadPuzzleProfile(signedIn)
      .then(setProfile)
      .catch(async (err: Error) => {
        setNotice(`${err.message} Your rating is kept in this browser for now.`);
        setProfile(await loadPuzzleProfile(false));
      });
    // Reload when the player changes (local players on GitHub Pages).
  }, [loading, signedIn, user?.id]);

  const record = useCallback(
    (p: Puzzle, moves: string[]) => {
      if (recorded.current) return;
      recorded.current = true;
      recordPuzzleAttempt(signedIn, p.id, moves)
        .then((r) => {
          setResult(r);
          setProfile(r.profile);
          setStreak((s) => (r.solved ? s + 1 : 0));
        })
        .catch((err: Error) => setNotice(err.message));
    },
    [signedIn],
  );

  const nextPuzzle = useCallback(() => {
    if (!profile) return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const p = pickPuzzle(profile.rating, new Set(profile.attempted));
    setPuzzle(p);
    setFen(p.fen);
    setLastMove(null);
    setResult(null);
    setHint(null);
    setMated(null);
    setPhase('intro');
    stepRef.current = 1;
    solverMoves.current = [];
    recorded.current = false;
    // The opponent plays the move that sets up the puzzle.
    later(() => {
      const c = new Chess(p.fen);
      const m = c.move(toMove(p.moves[0]));
      setFen(c.fen());
      setLastMove(m);
      playMove(!!m.captured);
      setPhase('play');
    }, 750);
  }, [profile]);

  // First puzzle once the rating is known.
  useEffect(() => {
    if (profile && !puzzle) nextPuzzle();
  }, [profile, puzzle, nextPuzzle]);

  function onMove(input: MoveInput): boolean {
    if (!puzzle || (phase !== 'play' && phase !== 'wrong')) return false;
    const step = stepRef.current;
    const uci = input.from + input.to + (input.promotion ?? '');

    if (!isCorrectMove(puzzle, step, fen, uci)) {
      playWrong();
      setPhase('wrong');
      record(puzzle, [...solverMoves.current, uci]);
      return false;
    }

    const c = new Chess(fen);
    const m = c.move(input);
    setFen(c.fen());
    setLastMove(m);
    setHint(null);
    playMove(!!m.captured);
    solverMoves.current.push(uci);

    if (c.isCheckmate() || step >= puzzle.moves.length - 1) {
      setPhase('solved');
      record(puzzle, solverMoves.current);
      if (c.isCheckmate()) {
        const [square] = c.findPiece({ type: 'k', color: c.turn() });
        setMated({ square, color: c.turn() });
        later(() => playGameEnd('win'), 600);
      } else {
        playGameEnd('win');
      }
      return true;
    }

    setPhase('play');
    const replyFen = c.fen();
    later(() => {
      const r = new Chess(replyFen);
      const reply = r.move(toMove(puzzle.moves[step + 1]));
      setFen(r.fen());
      setLastMove(reply);
      playMove(!!reply.captured);
      stepRef.current = step + 2;
    }, 450);
    return true;
  }

  function showHint() {
    if (!puzzle) return;
    setHint(puzzle.moves[stepRef.current].slice(0, 2));
    // A hint means it wasn't solved alone.
    record(puzzle, ['a1a1']); // counts as a miss
  }

  function showSolution() {
    if (!puzzle) return;
    record(puzzle, ['a1a1']); // counts as a miss
    setPhase('revealed');
    setHint(null);
    const c = new Chess(fen);
    const rest = puzzle.moves.slice(stepRef.current);
    rest.forEach((uci, i) =>
      later(() => {
        const m = c.move(toMove(uci));
        setFen(c.fen());
        setLastMove(m);
        playMove(!!m.captured);
        if (c.isCheckmate()) {
          const [square] = c.findPiece({ type: 'k', color: c.turn() });
          setMated({ square, color: c.turn() });
        }
      }, 500 + i * 750),
    );
  }

  const solver = puzzle ? solverColor(puzzle) : 'w';
  const sideName = solver === 'w' ? 'White' : 'Black';
  const isMate = puzzle?.kind.startsWith('mate');
  const rating = profile ? Math.round(profile.rating) : null;

  return (
    <div className="game-layout">
      <section className="board-column">
        <div className="board-stage">
          <ChessBoard
            id="puzzle"
            fen={fen || DEFAULT_POSITION}
            orientation={solver === 'w' ? 'white' : 'black'}
            movableColor={phase === 'play' || phase === 'wrong' ? solver : null}
            lastMove={lastMove}
            onMove={onMove}
            highlights={hint ? { [hint]: { boxShadow: 'inset 0 0 0 4px rgba(229, 72, 45, 0.9)' } } : undefined}
            overlay={
              mated ? (
                <CheckmateFx boardId="puzzle" kingSquare={mated.square} color={mated.color} orientation={solver === 'w' ? 'white' : 'black'} />
              ) : null
            }
          />
        </div>
      </section>

      <aside className="side-panel">
        <div className="panel game-panel">
          <div className="puzzle-head">
            <h1 className="panel-title">Puzzles</h1>
            <div className="puzzle-rating">
              <span className="muted small">Your rating</span>
              <strong>
                {rating ?? '…'}
                {profile && isProvisional(profile.rd) ? '?' : ''}
              </strong>
              {result?.counted && result.change !== 0 && (
                <span className={`rating-change ${result.change > 0 ? 'up' : 'down'}`}>
                  {result.change > 0 ? `+${result.change}` : result.change}
                </span>
              )}
            </div>
          </div>

          <div className={`puzzle-status status-${phase}`} aria-live="polite">
            {phase === 'loading' && <p>Finding a puzzle for you…</p>}
            {phase === 'intro' && <p>Watch your opponent's move…</p>}
            {phase === 'play' && (
              <>
                <p className="puzzle-prompt">
                  <span className={`color-swatch swatch-${solver === 'w' ? 'white' : 'black'}`} /> {sideName} to move
                </p>
                <p className="muted">
                  {isMate && puzzle ? `Find the ${KIND_LABEL[puzzle.kind].toLowerCase()}.` : 'Find the best move.'}
                  {stepRef.current > 1 ? ' Keep going.' : ''}
                </p>
              </>
            )}
            {phase === 'wrong' && (
              <>
                <p className="puzzle-prompt">That's not it.</p>
                <p className="muted">Try another move, or see the solution.</p>
              </>
            )}
            {phase === 'solved' && (
              <>
                <p className="puzzle-prompt">{result && !result.solved ? 'Solved, with help.' : 'Solved!'}</p>
                {puzzle && (
                  <p className="muted">
                    {KIND_LABEL[puzzle.kind]} · puzzle rated {puzzle.rating}
                  </p>
                )}
              </>
            )}
            {phase === 'revealed' && puzzle && (
              <>
                <p className="puzzle-prompt">Here's how it goes.</p>
                <p className="muted">
                  {KIND_LABEL[puzzle.kind]} · puzzle rated {puzzle.rating}
                </p>
              </>
            )}
          </div>

          <div className="game-actions">
            {(phase === 'play' || phase === 'wrong') && (
              <>
                <button type="button" className="button" onClick={showHint} disabled={!!hint}>
                  Hint
                </button>
                <button type="button" className="button button-ghost" onClick={showSolution}>
                  Show solution
                </button>
              </>
            )}
            {(phase === 'solved' || phase === 'revealed') && (
              <button type="button" className="button button-primary button-large" onClick={nextPuzzle}>
                Next puzzle
              </button>
            )}
          </div>

          <div className="puzzle-stats">
            <div>
              <strong>{streak}</strong>
              <span className="muted small">streak</span>
            </div>
            <div>
              <strong>{profile?.solved.length ?? 0}</strong>
              <span className="muted small">solved</span>
            </div>
            <div>
              <strong>{profile?.attempted.length ?? 0}</strong>
              <span className="muted small">tried</span>
            </div>
          </div>

          {puzzle && (phase === 'solved' || phase === 'revealed') && (
            <button
              type="button"
              className="link-button small"
              onClick={() => navigate('/analysis', { state: { fen: puzzle.fen } })}
            >
              Open this position in the analysis board
            </button>
          )}
          {notice && <p className="error-text small">{notice}</p>}
          {!loading && !signedIn && (
            <p className="muted small">
              {IS_ARTIFACT ? (
                'Your puzzle rating is kept in this browser. Sign in to Claude to keep it everywhere.'
              ) : (
                <>
                  Your puzzle rating is kept in this browser. <Link to="/signup">Sign up</Link> to keep it.
                </>
              )}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
