import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Logo } from '../components/Logo';
import { APP_NAME } from '../config';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';

type Mode = 'login' | 'signup';

export function AuthPage({ mode }: { mode: Mode }) {
  useTitle(mode === 'login' ? 'Log in' : 'Sign up');
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    params.get('error') === 'google' ? 'Google sign-in failed. Please try again.' : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    api
      .providers()
      .then((p) => setGoogleEnabled(p.google))
      .catch(() => {});
  }, []);

  // Already logged in? Go on.
  useEffect(() => {
    if (user) navigate(next, { replace: true });
  }, [user, next, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login' ? await api.login({ login, password }) : await api.signup({ username, email, password });
      setUser(res.user);
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page auth-page">
      <div className="panel auth-card">
        <div className="auth-logo">
          <Logo size={44} />
        </div>
        <h1 className="panel-title large center">{mode === 'login' ? `Log in to ${APP_NAME}` : 'Create your account'}</h1>
        {mode === 'signup' && <p className="muted center small">Save your games, track your results, and play from any device.</p>}

        {googleEnabled && (
          <>
            <a href="/api/auth/google" className="button button-google button-large">
              <GoogleIcon /> Continue with Google
            </a>
            <div className="divider">
              <span>or</span>
            </div>
          </>
        )}

        <form onSubmit={onSubmit} className="form" noValidate>
          {mode === 'signup' ? (
            <>
              <label>
                Username
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={20}
                  placeholder="3-20 letters, numbers, _ or -"
                />
              </label>
              <label>
                Email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
              </label>
            </>
          ) : (
            <label>
              Username or email
              <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" required />
            </label>
          )}
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'signup' ? 8 : undefined}
              placeholder={mode === 'signup' ? 'At least 8 characters' : undefined}
            />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="button button-primary button-large" disabled={submitting}>
            {submitting ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}
          </button>
        </form>

        <p className="center small muted">
          {mode === 'login' ? (
            <>
              New here? <Link to={`/signup${params.toString() ? `?${params}` : ''}`}>Create an account</Link>
            </>
          ) : (
            <>
              Already have an account? <Link to={`/login${params.toString() ? `?${params}` : ''}`}>Log in</Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Only allow redirects to paths on this site. */
function safeNext(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
