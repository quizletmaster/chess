import { Link, NavLink, useNavigate } from 'react-router';
import { APP_NAME } from '../config';
import { useAuth } from '../lib/auth';
import { Logo } from './Logo';

export function NavBar() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <Link to="/" className="brand">
          <Logo />
          <span>{APP_NAME}</span>
        </Link>
        <nav className="nav-links">
          <NavLink to="/play/computer">Play</NavLink>
          {user && <NavLink to={`/u/${user.username}`}>Profile</NavLink>}
        </nav>
        <div className="nav-account">
          {loading ? null : user ? (
            <>
              <Link to={`/u/${user.username}`} className="nav-user">
                {user.username}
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
