import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { APP_NAME, HAS_ONLINE, IS_ARTIFACT, IS_PAGES, profilePath } from '../config';
import { useAuth } from '../lib/auth';
import { setMuted, useMuted } from '../lib/sound';
import { Logo } from './Logo';

export function NavBar() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand">
          <Logo />
          <span>{APP_NAME}</span>
        </Link>
        <nav className="nav-links">
          {HAS_ONLINE && <NavLink to="/play/online">Play</NavLink>}
          <NavLink to="/play/computer">Computer</NavLink>
          <NavLink to="/puzzles">Puzzles</NavLink>
          <NavLink to="/analysis">Analysis</NavLink>
          {user && <NavLink to={profilePath(user.username)}>Profile</NavLink>}
        </nav>
        <div className="nav-account">
          <SoundToggle />
          {IS_ARTIFACT ? (
            // The artifact's Share / Comment / people controls, drawn in our own header.
            <>
              <claude-people />
              <claude-comment />
              <claude-share />
            </>
          ) : IS_PAGES ? (
            user && (
              <Link to="/login" state={{ from: location.pathname }} className="player-chip" title="Switch player">
                <span className="avatar avatar-user avatar-tiny" aria-hidden="true">
                  {user.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="player-chip-name">{user.username}</span>
                <span className="player-chip-switch">Switch</span>
              </Link>
            )
          ) : loading ? null : user ? (
            <>
              <Link to={profilePath(user.username)} className="nav-user">
                {user.username}
                <span className="nav-rating">
                  {user.rating}
                  {user.provisional ? '?' : ''}
                </span>
              </Link>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="button button-ghost button-small">
                Log in
              </Link>
              <Link to="/signup" className="button button-primary button-small">
                Sign up
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function SoundToggle() {
  const muted = useMuted();
  return (
    <button
      type="button"
      className="sound-toggle"
      onClick={() => setMuted(!muted)}
      aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
      title={muted ? 'Sound off' : 'Sound on'}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" stroke="none" />
        {muted ? (
          <path d="M17 9l5 6M22 9l-5 6" />
        ) : (
          <>
            <path d="M16.5 8.5a5 5 0 010 7" />
            <path d="M19 6a8.5 8.5 0 010 12" />
          </>
        )}
      </svg>
    </button>
  );
}
