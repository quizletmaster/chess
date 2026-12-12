import { useEffect, useRef } from 'react';

type Props = {
  /** Moves in SAN, e.g. ["e4", "e5", "Nf3"]. */
  moves: string[];
  /** Number of moves played in the position being shown (0 = start). */
  currentPly: number;
  onSelectPly: (ply: number) => void;
};

export function MoveList({ moves, currentPly, onSelectPly }: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the current move in view.
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (active) active.scrollIntoView({ block: 'nearest' });
    else if (currentPly === moves.length && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [currentPly, moves.length]);

  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push(
      <div className="move-row" key={i}>
        <span className="move-number">{i / 2 + 1}.</span>
        <MoveCell san={moves[i]} ply={i + 1} active={currentPly === i + 1} onSelect={onSelectPly} />
        {moves[i + 1] !== undefined ? (
          <MoveCell san={moves[i + 1]} ply={i + 2} active={currentPly === i + 2} onSelect={onSelectPly} />
        ) : (
          <span />
        )}
      </div>,
    );
  }

  return (
    <div className="move-list" ref={listRef}>
      {moves.length === 0 ? <p className="muted move-list-empty">Moves will appear here.</p> : rows}
    </div>
  );
}

function MoveCell({
  san,
  ply,
  active,
  onSelect,
}: {
  san: string;
  ply: number;
  active: boolean;
  onSelect: (ply: number) => void;
}) {
  return (
    <button type="button" className="move" data-active={active} onClick={() => onSelect(ply)}>
      {san}
    </button>
  );
}
