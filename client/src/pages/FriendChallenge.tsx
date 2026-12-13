import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Challenge } from '../../../shared/lobby.js';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';
import { describeChallenge, useOnline } from '../online/OnlineProvider';

/** Where a friend lands from a challenge link. */
export function FriendChallenge() {
  useTitle('Challenge');
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const online = useOnline();
  const navigate = useNavigate();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!online) return;
    online.getChallenge(id).then(setChallenge, (err: Error) => setError(err.message));
  }, [online, id]);

  if (!loading && !user) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">You've been challenged</h1>
          <p className="muted" style={{ marginBottom: '1rem' }}>
            Log in or create an account to accept.
          </p>
          <div className="game-actions">
            <Link to={`/signup?next=/play/friend/${id}`} className="button button-primary">
              Sign up
            </Link>
            <Link to={`/login?next=/play/friend/${id}`} className="button">
              Log in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <div className="panel challenge-card">
        {error ? (
          <>
            <h1 className="panel-title large">Challenge not found</h1>
            <p className="muted" style={{ marginBottom: '1rem' }}>
              {error}
            </p>
            <Link to="/play/online" className="button">
              Go to the lobby
            </Link>
          </>
        ) : !challenge ? (
          <p className="muted">Looking up the challenge…</p>
        ) : challenge.by.id === user?.id ? (
          <>
            <h1 className="panel-title large">That's your challenge</h1>
            <p className="muted">Send the link to a friend. The game starts as soon as they accept.</p>
          </>
        ) : (
          <>
            <div className="challenge-glyph" aria-hidden="true">
              ♞
            </div>
            <h1 className="panel-title large">
              {challenge.by.name} wants a game
            </h1>
            <p className="muted" style={{ marginBottom: '1.25rem' }}>
              {challenge.by.rating}
              {challenge.by.provisional ? '?' : ''} · {describeChallenge(challenge)}
            </p>
            {challenge.status === 'open' ? (
              <div className="game-actions">
                <button
                  type="button"
                  className="button button-primary button-large"
                  onClick={async () => {
                    try {
                      navigate(`/play/live/${await online!.acceptChallenge(id)}`);
                    } catch (err) {
                      setError((err as Error).message);
                    }
                  }}
                >
                  Accept and play
                </button>
              </div>
            ) : (
              <p>This challenge is no longer open.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
