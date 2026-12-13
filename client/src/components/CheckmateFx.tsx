import { useMemo } from 'react';

type Props = {
  /** The board's id (the `id` passed to ChessBoard), used to find the king's piece element. */
  boardId: string;
  /** Square of the king that was mated, e.g. "e8". */
  kingSquare: string;
  /** Color of the mated king. */
  color: 'w' | 'b';
  orientation: 'white' | 'black';
};

/** Topples the mated king, sends shockwaves out from its square and drops a "Checkmate" banner. */
export function CheckmateFx({ boardId, kingSquare, color, orientation }: Props) {
  const file = kingSquare.charCodeAt(0) - 97;
  const rank = Number(kingSquare[1]);
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 8 - rank : rank - 1;
  const center = { left: `${(col + 0.5) * 12.5}%`, top: `${(row + 0.5) * 12.5}%` };

  // Splinters flying off the king's square.
  const particles = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => {
        const angle = (i / 18) * Math.PI * 2 + Math.random() * 0.4;
        const distance = 60 + Math.random() * 90;
        return {
          dx: `${Math.cos(angle) * distance}px`,
          dy: `${Math.sin(angle) * distance}px`,
          size: 4 + Math.random() * 6,
          delay: Math.random() * 120,
          tone: i % 3,
        };
      }),
    [],
  );

  const pieceId = `${boardId}-piece-${color}K-${kingSquare}`;

  return (
    <div className="mate-fx" aria-hidden="true">
      <style>{`#${pieceId} > * { animation: king-topple 1.1s cubic-bezier(.55,-0.35,.45,1.35) .25s both; transform-origin: 50% 88%; }`}</style>
      <div className="mate-glow" style={center} />
      <div className="mate-ring" style={center} />
      <div className="mate-ring mate-ring-late" style={center} />
      {particles.map((p, i) => (
        <span
          key={i}
          className={`mate-chip mate-chip-${p.tone}`}
          style={
            {
              ...center,
              width: p.size,
              height: p.size,
              animationDelay: `${180 + p.delay}ms`,
              '--dx': p.dx,
              '--dy': p.dy,
            } as React.CSSProperties
          }
        />
      ))}
      <div className="mate-banner">
        <span>Checkmate</span>
      </div>
    </div>
  );
}
