import type { PieceSymbol } from 'chess.js';
import { formatClock } from '../../../shared/clock.js';

const PIECE_GLYPH: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };

type Props = {
  name: string;
  subtitle?: string;
  avatar: 'user' | 'engine';
  /** Pieces this player has captured from the opponent. */
  captured: PieceSymbol[];
  /** Material lead in pawns, shown as "+3" when positive. */
  advantage: number;
  /** Remaining time in ms, or null for untimed games. */
  timeMs: number | null;
  clockActive: boolean;
  thinking?: boolean;
};

export function PlayerBar({ name, subtitle, avatar, captured, advantage, timeMs, clockActive, thinking }: Props) {
  const low = timeMs !== null && timeMs < 20_000;
  return (
    <div className="player-bar">
      <div className={`avatar avatar-${avatar}`} aria-hidden="true">
        {avatar === 'engine' ? '♞' : name.slice(0, 1).toUpperCase()}
      </div>
      <div className="player-info">
        <div className="player-name">
          {name}
          {subtitle && <span className="player-subtitle">{subtitle}</span>}
          {thinking && (
            <span className="thinking" aria-label="thinking">
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        <div className="captured" aria-label="Captured pieces">
          {captured.map((p, i) => (
            <span key={i} className="captured-piece">
              {PIECE_GLYPH[p]}
            </span>
          ))}
          {advantage > 0 && <span className="advantage">+{advantage}</span>}
        </div>
      </div>
      {timeMs !== null && (
        <div className={`clock${clockActive ? ' clock-active' : ''}${low ? ' clock-low' : ''}`}>{formatClock(timeMs)}</div>
      )}
    </div>
  );
}
