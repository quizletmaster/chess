import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChessBoard } from '../components/ChessBoard';
import { APP_NAME } from '../config';
import { api, type GameSummary } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';
import { GameTable } from './Profile';

// A position from the Italian Game, for the hero board.
const HERO_FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

export function Home() {
  useTitle('');
  const { user } = useAuth();
  const [recent, setRecent] = useState<GameSummary[] | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .getUserGames(user.username, 0, 5)
      .then((res) => setRecent(res.games))
      .catch(() => setRecent([]));
  }, [user]);

  return (
    <div className="page">
      <section className="hero">
        <div className="hero-board">
          <ChessBoard id="hero" fen={HERO_FEN} orientation="white" movableColor={null} />
        </div>
        <div className="hero-copy">
          <h1>Play chess online on {APP_NAME}</h1>
          <p className="muted">
            Challenge Stockfish at eight difficulty levels, from total beginner to grandmaster strength. Create an account to
            save every game and track your results.
          </p>
          <div className="hero-actions">
            <Link to="/play/computer" className="button button-primary button-large">
              <span aria-hidden="true">♞</span> Play the computer
            </Link>
            {!user && (
              <Link to="/signup" className="button button-large">
                Create a free account
              </Link>
            )}
          </div>
          <ul className="feature-list">
            <li>Drag-and-drop or click-to-move with legal move hints</li>
            <li>Bullet, blitz, rapid and classical clocks</li>
            <li>Replay and download every game as PGN</li>
          </ul>
        </div>
      </section>

      {user && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Your recent games</h2>
            <Link to={`/u/${user.username}`} className="small">
              View all
            </Link>
          </div>
          {recent === null ? (
            <p className="muted">Loading…</p>
          ) : recent.length === 0 ? (
            <p className="muted">
              No games yet. <Link to="/play/computer">Play your first game</Link>.
            </p>
          ) : (
            <GameTable games={recent} username={user.username} />
          )}
        </section>
      )}
    </div>
  );
}
