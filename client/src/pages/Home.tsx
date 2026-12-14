import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChessBoard } from '../components/ChessBoard';
import { HAS_ONLINE, IS_ARTIFACT, IS_PAGES, profilePath } from '../config';
import { api, type GameSummary } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';
import { GameTable } from './Profile';

// Paul Morphy's Opera Game (Paris, 1858), the final position after 17.Rd8#.
const OPERA_GAME_FEN = '1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17';

export const MODES = [
  { to: '/play/online', glyph: '♟', title: 'Play online', text: 'Get paired with someone near your rating.', ready: HAS_ONLINE },
  { to: '/play/friend', glyph: '♞', title: 'Challenge a friend', text: IS_ARTIFACT ? 'Ask someone who has this page open, or leave an open challenge.' : 'Send a link. The game starts when they open it.', ready: HAS_ONLINE },
  { to: '/play/computer', glyph: '♜', title: 'Play the computer', text: 'Eight levels of Stockfish, from patient to merciless.', ready: true },
  { to: '/puzzles', glyph: '♝', title: 'Puzzles', text: 'Positions from real blunders. Find the move that punishes it.', ready: true },
  { to: '/analysis', glyph: '♛', title: 'Analysis board', text: 'Set up any position and let the engine weigh in.', ready: true },
];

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

  const modes = MODES.filter((m) => m.ready);
  const primary = modes[0];

  return (
    <div className="page">
      <section className="hero">
        <div className="hero-copy">
          <p className="kicker">
            {user ? (IS_PAGES ? `Playing as ${user.username}` : `Welcome back, ${user.username}`) : 'Open late, every night'}
          </p>
          <h1>Pull up a chair.</h1>
          <p className="lede">
            {IS_PAGES
              ? 'Sit down against Stockfish at any level, sharpen up on puzzles, or dig into a position with the engine. Your games are kept in this browser, so you can go back and find the move where it turned.'
              : 'Play someone across the world, send a friend a challenge, or sit down against Stockfish. Every game is kept, so you can go back and find the move where it turned.'}
          </p>
          <div className="hero-actions">
            <Link to={primary.to} className="button button-primary button-large">
              {primary.title}
            </Link>
            {!user && !IS_ARTIFACT && (
              <Link to="/signup" className="button button-large">
                Join the club
              </Link>
            )}
          </div>
        </div>
        <figure className="hero-board">
          <ChessBoard id="hero" fen={OPERA_GAME_FEN} orientation="white" movableColor={null} lastMove={{ from: 'd1', to: 'd8' }} />
          <figcaption>
            Morphy against the Duke of Brunswick and Count Isouard, Paris 1858. Two sacrifices, then 17. Rd8 mate.
          </figcaption>
        </figure>
      </section>

      <nav className="modes" aria-label="Ways to play">
        {modes.map((m) => (
          <Link key={m.to} to={m.to} className="mode">
            <span className="mode-glyph" aria-hidden="true">
              {m.glyph}
            </span>
            <span className="mode-title">{m.title}</span>
            <span className="mode-text">{m.text}</span>
          </Link>
        ))}
      </nav>

      {user && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Your recent games</h2>
            <Link to={profilePath(user.username)} className="small">
              All games
            </Link>
          </div>
          {recent === null ? (
            <p className="muted">Fetching your games…</p>
          ) : recent.length === 0 ? (
            <p className="muted">
              Nothing yet. <Link to="/play/computer">Play your first game</Link>.
            </p>
          ) : (
            <GameTable games={recent} username={user.username} />
          )}
        </section>
      )}
    </div>
  );
}
