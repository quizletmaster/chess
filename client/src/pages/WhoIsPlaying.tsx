import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../lib/auth';
import { useTitle } from '../lib/format';
import {
  createProfile,
  listProfiles,
  localGames,
  localProfile,
  localPuzzleProfile,
  removeProfile,
  switchProfile,
} from '../lib/localStore';

/**
 * The GitHub Pages "login": pick who's playing on this device, or add a player.
 * Each player has their own games and puzzle rating. No passwords.
 */
export function WhoIsPlaying({ startAdding = false }: { startAdding?: boolean }) {
  useTitle("Who's playing?");
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const backTo = from && from !== '/login' && from !== '/signup' ? from : '/';

  const [profiles, setProfiles] = useState(listProfiles);
  const [currentId, setCurrentId] = useState(() => localProfile().id);
  const [adding, setAdding] = useState(startAdding);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  async function choose(id: string) {
    switchProfile(id);
    await refresh();
    navigate(backTo);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      createProfile(name);
      await refresh();
      navigate(backTo);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(id: string) {
    removeProfile(id);
    setProfiles(listProfiles());
    setCurrentId(localProfile().id);
    setConfirmRemove(null);
    await refresh();
  }

  return (
    <div className="page who">
      <header>
        <h1 className="lobby-title">Who's playing?</h1>
        <p className="muted">
          Each player gets their own games and puzzle rating. Players are kept in this browser, with no passwords, so
          anyone using it can switch.
        </p>
      </header>

      <div className="who-grid">
        {profiles.map((p) => {
          const games = localGames(p.id).length;
          const puzzles = localPuzzleProfile(p.id);
          const isCurrent = p.id === currentId;
          return (
            <div className="who-card" data-current={isCurrent} key={p.id}>
              <button type="button" className="who-pick" onClick={() => choose(p.id)}>
                <span className="avatar avatar-user who-avatar" aria-hidden="true">
                  {p.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="who-name">{p.username}</span>
                <span className="muted small">
                  {games} {games === 1 ? 'game' : 'games'} · puzzles {Math.round(puzzles.rating)}
                  {puzzles.attempted.length === 0 ? '?' : ''}
                </span>
                {isCurrent && <span className="who-badge">Playing now</span>}
              </button>
              {profiles.length > 1 &&
                (confirmRemove === p.id ? (
                  <div className="who-remove-confirm">
                    <span className="small">Remove {p.username} and their games?</span>
                    <div className="game-actions">
                      <button type="button" className="button button-danger button-small" onClick={() => remove(p.id)}>
                        Remove
                      </button>
                      <button type="button" className="button button-small" onClick={() => setConfirmRemove(null)}>
                        Keep
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="link-button small who-remove" onClick={() => setConfirmRemove(p.id)}>
                    Remove
                  </button>
                ))}
            </div>
          );
        })}

        {adding ? (
          <form className="who-card who-new" onSubmit={add}>
            <label htmlFor="who-name">New player's name</label>
            <input
              id="who-name"
              value={name}
              autoFocus
              maxLength={20}
              placeholder="e.g. Sam"
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
            {error && <p className="error-text small">{error}</p>}
            <div className="game-actions">
              <button type="submit" className="button button-primary">
                Start playing
              </button>
              <button type="button" className="button button-ghost" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="who-card who-add" onClick={() => setAdding(true)}>
            <span className="who-plus" aria-hidden="true">
              +
            </span>
            <span className="who-name">New player</span>
          </button>
        )}
      </div>
    </div>
  );
}
