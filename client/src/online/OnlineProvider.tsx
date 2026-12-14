import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Challenge } from '../../../shared/lobby.js';
import { HAS_ONLINE, IS_ARTIFACT } from '../config';
import { useAuth } from '../lib/auth';
import { playRingtone } from '../lib/sound';
import { ArtifactTransport } from './artifact';
import type { OnlineTransport } from './transport';

const OnlineContext = createContext<OnlineTransport | null>(null);

/** Online play is available to signed-in players; this provides the right transport. */
export function OnlineProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const [transport, setTransport] = useState<OnlineTransport | null>(null);
  const userId = user?.id ?? null;
  const userName = user?.username ?? '';

  useEffect(() => {
    if (IS_ARTIFACT) {
      setTransport(new ArtifactTransport());
      return;
    }
    if (!HAS_ONLINE || loading || !userId) {
      setTransport(null);
      return;
    }
    let closed = false;
    let created: { close(): void } | null = null;
    // Loaded on demand, so the artifact build doesn't include Socket.IO.
    void import('./server').then(({ ServerTransport }) => {
      if (closed) return;
      const t = new ServerTransport({ id: userId, name: userName });
      created = t;
      setTransport(t);
    });
    return () => {
      closed = true;
      created?.close();
    };
  }, [userId, userName, loading]);

  return (
    <OnlineContext.Provider value={transport}>
      {children}
      {transport && <OnlineListener transport={transport} />}
    </OnlineContext.Provider>
  );
}

export function useOnline() {
  return useContext(OnlineContext);
}

/** App-wide: rings and opens the game when one starts; shows incoming challenges. */
function OnlineListener({ transport }: { transport: OnlineTransport }) {
  const navigate = useNavigate();
  const [incoming, setIncoming] = useState<Challenge[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const offStart = transport.onGameStart((gameId) => {
      playRingtone();
      navigate(`/play/live/${gameId}`);
    });
    const offIncoming = transport.onIncomingChallenge((c) => {
      playRingtone();
      setIncoming((list) => [...list.filter((x) => x.id !== c.id), c]);
      setTimeout(() => setIncoming((list) => list.filter((x) => x.id !== c.id)), 90_000);
    });
    return () => {
      offStart();
      offIncoming();
    };
  }, [transport, navigate]);

  if (incoming.length === 0 && !error) return null;
  return (
    <div className="toasts" role="status">
      {incoming.map((c) => (
        <div className="toast" key={c.id}>
          <div className="toast-glyph" aria-hidden="true">
            ♞
          </div>
          <div className="toast-body">
            <strong>
              {c.by.name} ({c.by.rating}
              {c.by.provisional ? '?' : ''}) challenges you
            </strong>
            <span className="muted small">
              {describeChallenge(c)}
            </span>
            <div className="toast-actions">
              <button
                type="button"
                className="button button-primary button-small"
                onClick={async () => {
                  setIncoming((l) => l.filter((x) => x.id !== c.id));
                  try {
                    const gameId = await transport.acceptChallenge(c.id);
                    navigate(`/play/live/${gameId}`);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                Accept
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() => {
                  setIncoming((l) => l.filter((x) => x.id !== c.id));
                  void transport.declineChallenge(c.id).catch(() => {});
                }}
              >
                Decline
              </button>
            </div>
          </div>
        </div>
      ))}
      {error && (
        <div className="toast toast-error">
          <div className="toast-body">
            <span>{error}</span>
            <button type="button" className="link-button small" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function describeChallenge(c: Pick<Challenge, 'timeControl' | 'rated' | 'color'>, perspective: 'them' | 'me' = 'them') {
  const [m, inc] = c.timeControl.split('+');
  const clock = inc === '0' ? `${m} min` : `${m} | ${inc}`;
  // c.color is the challenger's choice; flip it for the person receiving.
  const challengerColor = c.color;
  const yours = perspective === 'me' ? challengerColor : challengerColor === 'white' ? 'black' : challengerColor === 'black' ? 'white' : 'random';
  const side = yours === 'random' ? 'random colors' : `you play ${yours}`;
  return `${clock} · ${c.rated ? 'rated' : 'casual'} · ${side}`;
}
