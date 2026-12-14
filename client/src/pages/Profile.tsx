import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { IS_ARTIFACT, IS_PAGES, profilePath } from '../config';
import { api, type GameSummary, type PublicUser, type Stats } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate, formatTimeControl, moveCount, outcomeFor, sideName, useTitle } from '../lib/format';
import { terminationLabel } from '../../../shared/status.js';

export function Profile() {
  const { username = '' } = useParams();
  const { user: me } = useAuth();
  const [profile, setProfile] = useState<{ user: PublicUser; stats: Stats } | null>(null);
  const [games, setGames] = useState<GameSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  useTitle(profile?.user.username ?? username);

  useEffect(() => {
    let ignore = false;
    setProfile(null);
    setGames([]);
    setError(null);
    Promise.all([api.getUser(username), api.getUserGames(username, 0)])
      .then(([p, g]) => {
        if (ignore) return;
        setProfile(p);
        setGames(g.games);
        setHasMore(g.hasMore);
      })
      .catch((err: Error) => !ignore && setError(err.message));
    return () => {
      ignore = true;
    };
    // Reload when the signed-in player changes (local players on GitHub Pages).
  }, [username, me?.id, me?.username]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const g = await api.getUserGames(username, games.length);
      setGames((prev) => [...prev, ...g.games]);
      setHasMore(g.hasMore);
    } finally {
      setLoadingMore(false);
    }
  }

  if (error) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Player not found</h1>
          <p className="muted">{error}</p>
        </div>
      </div>
    );
  }
  if (!profile) return <div className="page narrow muted">Loading profile…</div>;

  const { user, stats } = profile;
  const isMe = me?.id === user.id;
  const winRate = stats.games ? Math.round((stats.wins / stats.games) * 100) : 0;

  return (
    <div className="page">
      <div className="panel profile-header">
        <div className="avatar avatar-user avatar-large" aria-hidden="true">
          {user.username.slice(0, 1).toUpperCase()}
        </div>
        <div className="profile-name">
          {isMe && !IS_ARTIFACT ? <UsernameEditor current={user.username} /> : <h1>{user.username}</h1>}
          <div className="muted small">
            {IS_PAGES
              ? 'Your games are saved in this browser'
              : user.createdAt
                ? `Joined ${formatDate(user.createdAt)}`
                : 'Signed in with Claude'}
          </div>
        </div>
        {isMe && (
          <Link to="/play/computer" className="button button-primary">
            Play now
          </Link>
        )}
      </div>

      <div className="stats-grid">
        <StatCard label="Games" value={stats.games} />
        <StatCard label="Wins" value={stats.wins} tone="win" />
        <StatCard label="Losses" value={stats.losses} tone="loss" />
        <StatCard label="Draws" value={stats.draws} tone="draw" />
        <StatCard label="Win rate" value={`${winRate}%`} />
      </div>

      <div className="panel">
        <h2 className="panel-title">Game history</h2>
        {games.length === 0 ? (
          <p className="muted">
            No games yet.{' '}
            {isMe && (
              <>
                <Link to="/play/computer">Play the computer</Link> to get started.
              </>
            )}
          </p>
        ) : (
          <GameTable games={games} username={user.username} />
        )}
        {hasMore && (
          <button type="button" className="button button-ghost load-more" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number | string; tone?: 'win' | 'loss' | 'draw' }) {
  return (
    <div className={`stat-card${tone ? ` stat-${tone}` : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function GameTable({ games, username }: { games: GameSummary[]; username: string }) {
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table className="game-table">
        <thead>
          <tr>
            <th>Players</th>
            <th>Result</th>
            <th className="hide-mobile">Moves</th>
            <th className="hide-mobile">Time</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {games.map((g) => {
            const outcome = outcomeFor(g, username);
            return (
              <tr key={g.id} onClick={() => navigate(`/game/${g.id}`)} className="clickable">
                <td>
                  <div className="players-cell">
                    <span>
                      <span className="color-swatch swatch-white" /> {sideName(g, 'white')}
                    </span>
                    <span>
                      <span className="color-swatch swatch-black" /> {sideName(g, 'black')}
                    </span>
                  </div>
                </td>
                <td>
                  <Link to={`/game/${g.id}`} className={`result-badge result-${outcome}`} onClick={(e) => e.stopPropagation()}>
                    {outcome === 'win' ? 'Won' : outcome === 'loss' ? 'Lost' : 'Draw'}
                  </Link>
                  <div className="muted small">{terminationLabel(g.termination)}</div>
                </td>
                <td className="hide-mobile">{moveCount(g.plyCount)}</td>
                <td className="hide-mobile">{formatTimeControl(g.timeControl)}</td>
                <td className="nowrap">{formatDate(g.endedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function UsernameEditor({ current }: { current: string }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (value.trim() === current) {
      setEditing(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { user } = await api.updateMe({ username: value.trim() });
      setUser(user);
      setEditing(false);
      navigate(profilePath(user.username), { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <h1>
        {current}{' '}
        <button type="button" className="link-button small" onClick={() => setEditing(true)}>
          Edit
        </button>
      </h1>
    );
  }
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={20} autoFocus aria-label="New username" />
      <button type="submit" className="button button-primary button-small" disabled={saving}>
        Save
      </button>
      <button
        type="button"
        className="button button-ghost button-small"
        onClick={() => {
          setEditing(false);
          setValue(current);
          setError(null);
        }}
      >
        Cancel
      </button>
      {error && <p className="error-text small">{error}</p>}
    </form>
  );
}
