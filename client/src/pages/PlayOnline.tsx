import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Challenge, ColorChoice, LobbyState } from '../../../shared/lobby.js';
import { ONLINE_TIME_CONTROLS } from '../../../shared/online.js';
import { HAS_ONLINE, IS_ARTIFACT } from '../config';
import { useAuth } from '../lib/auth';
import { formatTimeControl, useTitle } from '../lib/format';
import { describeChallenge, useOnline } from '../online/OnlineProvider';
import type { Me } from '../online/transport';

const KIND: Record<string, string> = { '1+0': 'Bullet', '3+2': 'Blitz', '5+0': 'Blitz', '10+0': 'Rapid', '15+10': 'Rapid' };

export function PlayOnline({ friendMode = false }: { friendMode?: boolean }) {
  useTitle(friendMode ? 'Challenge a friend' : 'Play online');
  const { user, loading } = useAuth();
  const online = useOnline();
  const navigate = useNavigate();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [lobby, setLobby] = useState<LobbyState>({ online: [], challenges: [] });
  const [activeGame, setActiveGame] = useState<string | null>(null);
  const [timeControl, setTimeControl] = useState<string>('5+0');
  const [color, setColor] = useState<ColorChoice>('random');
  const [rated, setRated] = useState(true);
  const [seeking, setSeeking] = useState(false);
  const [myChallenge, setMyChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!online) return;
    let alive = true;
    online.me().then((m) => alive && setMe(m));
    online.activeGame().then((id) => alive && setActiveGame(id), () => {});
    const off = online.watchLobby((l) => alive && setLobby(l));
    return () => {
      alive = false;
      off();
    };
  }, [online]);

  // Leaving the page cancels a pending search.
  useEffect(() => {
    if (!seeking || !online) return;
    return () => void online.cancelSeek().catch(() => {});
  }, [seeking, online]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!HAS_ONLINE) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Online play needs the server</h1>
          <p className="muted" style={{ marginBottom: '1rem' }}>
            This version runs entirely in your browser, so there's nobody to pair you with. Everything else works here.
          </p>
          <Link to="/play/computer" className="button button-primary">
            Play the computer
          </Link>
        </div>
      </div>
    );
  }

  // Not able to play online yet.
  if (!IS_ARTIFACT && !loading && !user) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Play people, not engines</h1>
          <p className="muted" style={{ marginBottom: '1rem' }}>
            Online games are rated, so you need an account. It takes ten seconds.
          </p>
          <div className="game-actions">
            <Link to="/signup?next=/play/online" className="button button-primary">
              Sign up
            </Link>
            <Link to="/login?next=/play/online" className="button">
              Log in
            </Link>
          </div>
        </div>
      </div>
    );
  }
  if (me === null) {
    return (
      <div className="page narrow">
        <div className="panel">
          <h1 className="panel-title large">Online play isn't available here</h1>
          <p className="muted">Open this page signed in to Claude, with access to edit or contribute, to play other people.</p>
        </div>
      </div>
    );
  }

  const others = lobby.online.filter((p) => p.id !== me?.id);
  const openChallenges = lobby.challenges.filter((c) => c.by.id !== me?.id);
  const shareLink = myChallenge && !IS_ARTIFACT ? `${window.location.origin}/play/friend/${myChallenge.id}` : '';

  return (
    <div className="page lobby">
      <header className="lobby-head">
        <div>
          <h1 className="lobby-title">{friendMode ? 'Challenge a friend' : 'Play online'}</h1>
          <p className="muted">
            {friendMode
              ? 'Pick the clock and your color, then send the challenge.'
              : 'Pick a clock. You get paired with whoever is closest to your rating.'}
          </p>
        </div>
        {activeGame && (
          <Link to={`/play/live/${activeGame}`} className="button button-primary">
            Back to your game
          </Link>
        )}
      </header>

      <div className="lobby-grid">
        <section className="panel">
          {!friendMode ? (
            <>
              <h2 className="panel-title">Quick pairing</h2>
              <div className="pairing-grid">
                {ONLINE_TIME_CONTROLS.map((tc) => (
                  <button
                    key={tc}
                    type="button"
                    className="pairing-option"
                    data-selected={seeking && timeControl === tc}
                    disabled={seeking}
                    onClick={() =>
                      run(async () => {
                        setTimeControl(tc);
                        setSeeking(true);
                        await online!.seek(tc).catch((err) => {
                          setSeeking(false);
                          throw err;
                        });
                      })
                    }
                  >
                    <span className="pairing-time">{formatTimeControl(tc)}</span>
                    <span className="pairing-kind">{KIND[tc]}</span>
                  </button>
                ))}
              </div>
              {seeking && (
                <div className="seeking">
                  <div className="seeking-anim" aria-hidden="true">
                    <span>♙</span>
                    <span>♘</span>
                    <span>♗</span>
                  </div>
                  <div>
                    <strong>Looking for an opponent…</strong>
                    <div className="muted small">
                      {formatTimeControl(timeControl)} · rated. You'll hear a ring when someone sits down.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="button button-ghost"
                    onClick={() =>
                      run(async () => {
                        setSeeking(false);
                        await online!.cancelSeek();
                      })
                    }
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          ) : (
            <ChallengeForm
              timeControl={timeControl}
              setTimeControl={setTimeControl}
              color={color}
              setColor={setColor}
              rated={rated}
              setRated={setRated}
              pending={myChallenge}
              onCreate={() =>
                run(async () => {
                  setMyChallenge(await online!.createChallenge({ timeControl, color, rated }));
                })
              }
              onCancel={() =>
                run(async () => {
                  if (myChallenge) await online!.cancelChallenge(myChallenge.id);
                  setMyChallenge(null);
                })
              }
            >
              {myChallenge && (
                <div className="challenge-pending">
                  {shareLink ? (
                    <>
                      <p>Send this link to your friend. The game starts when they open it.</p>
                      <div className="inline-form">
                        <input readOnly value={shareLink} onFocus={(e) => e.target.select()} aria-label="Challenge link" />
                        <button
                          type="button"
                          className="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(shareLink);
                              setCopied(true);
                              setTimeout(() => setCopied(false), 1500);
                            } catch {
                              // the field is selectable as a fallback
                            }
                          }}
                        >
                          {copied ? 'Copied!' : 'Copy'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p>
                      Your challenge is open. Anyone with access to this page can accept it from their lobby, or pick a
                      player below to ask them directly.
                    </p>
                  )}
                </div>
              )}
            </ChallengeForm>
          )}
          {error && <p className="error-text">{error}</p>}
          {!friendMode && (
            <p className="muted small lobby-switch">
              Rather play someone you know? <Link to="/play/friend">Challenge a friend</Link>
            </p>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">Here now</h2>
          {others.length === 0 ? (
            <p className="muted">
              {IS_ARTIFACT
                ? "Nobody else has the page open. Share it with a friend (they'll need edit access to play)."
                : 'Nobody else is online right now.'}
            </p>
          ) : (
            <ul className="people">
              {others.map((p) => (
                <li key={p.id}>
                  <span className="avatar avatar-user avatar-small" aria-hidden="true">
                    {p.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="person-name">
                    {p.name}
                    <span className="muted small">
                      {' '}
                      {p.rating}
                      {p.provisional ? '?' : ''}
                    </span>
                  </span>
                  <span className={`person-status status-${p.status}`}>{p.status === 'idle' ? 'here' : p.status}</span>
                  <button
                    type="button"
                    className="button button-small"
                    disabled={p.status === 'playing'}
                    onClick={() =>
                      run(async () => {
                        setMyChallenge(await online!.createChallenge({ timeControl, color, rated, to: p.id }));
                      })
                    }
                  >
                    Challenge
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h2 className="panel-title" style={{ marginTop: '1.25rem' }}>
            Open challenges
          </h2>
          {openChallenges.length === 0 ? (
            <p className="muted">None right now.</p>
          ) : (
            <ul className="people">
              {openChallenges.map((c) => (
                <li key={c.id}>
                  <span className="avatar avatar-user avatar-small" aria-hidden="true">
                    {c.by.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="person-name">
                    {c.by.name}
                    <span className="muted small"> {describeChallenge(c)}</span>
                  </span>
                  <button
                    type="button"
                    className="button button-primary button-small"
                    onClick={() =>
                      run(async () => {
                        const id = await online!.acceptChallenge(c.id);
                        navigate(`/play/live/${id}`);
                      })
                    }
                  >
                    Accept
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function ChallengeForm(props: {
  timeControl: string;
  setTimeControl: (tc: string) => void;
  color: ColorChoice;
  setColor: (c: ColorChoice) => void;
  rated: boolean;
  setRated: (r: boolean) => void;
  pending: Challenge | null;
  onCreate: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const { timeControl, setTimeControl, color, setColor, rated, setRated, pending, onCreate, onCancel, children } = props;
  return (
    <div className="setup-panel">
      <h2 className="panel-title">Your challenge</h2>
      <div className="field-label">Clock</div>
      <div className="time-grid">
        {ONLINE_TIME_CONTROLS.map((tc) => (
          <button key={tc} type="button" data-selected={timeControl === tc} disabled={!!pending} onClick={() => setTimeControl(tc)}>
            <span>{formatTimeControl(tc)}</span>
            <span className="time-kind">{KIND[tc]}</span>
          </button>
        ))}
      </div>
      <div className="field-label">You play</div>
      <div className="segmented">
        {(['white', 'random', 'black'] as const).map((c) => (
          <button key={c} type="button" data-selected={color === c} disabled={!!pending} onClick={() => setColor(c)}>
            <span className={`color-swatch swatch-${c}`} />
            {c === 'random' ? 'Random' : c === 'white' ? 'White' : 'Black'}
          </button>
        ))}
      </div>
      <label className="switch">
        <input type="checkbox" checked={rated} disabled={!!pending} onChange={(e) => setRated(e.target.checked)} />
        <span>Rated</span>
      </label>
      {pending ? (
        <>
          {children}
          <button type="button" className="button button-ghost" onClick={onCancel}>
            Cancel challenge
          </button>
        </>
      ) : (
        <button type="button" className="button button-primary button-large" onClick={onCreate}>
          Create challenge
        </button>
      )}
    </div>
  );
}
