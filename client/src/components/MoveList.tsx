import { useEffect, useRef } from 'react';

export type MoveMark = 'best' | 'inaccuracy' | 'mistake' | 'blunder';
const MARK_TEXT: Record<MoveMark, string> = { best: '!', inaccuracy: '?!', mistake: '?', blunder: '??' };

type Props = {
  /** Moves in SAN, e.g. ["e4", "e5", "Nf3"]. */
  moves: string[];
  /** Number of moves played in the position being shown (0 = start). */
  currentPly: number;
  onSelectPly: (ply: number) => void;
  /** Optional review annotations, one per move. */
  marks?: (MoveMark | null)[];
  /** Column headings, e.g. the players' names. */
  whiteLabel?: string;
  blackLabel?: string;
};

/** The moves, written on a tournament scoresheet. */
export function MoveList({ moves, currentPly, onSelectPly, marks, whiteLabel = 'White', blackLabel = 'Black' }: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the current move in view.
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (active) active.scrollIntoView({ block: 'nearest' });
    else if (currentPly === moves.length && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [currentPly, moves.length]);

  const cell = (i: number) =>
    moves[i] === undefined ? (
      <span />
    ) : (
      <button type="button" className="move" data-active={currentPly === i + 1} onClick={() => onSelectPly(i + 1)}>
        {moves[i]}
        {marks?.[i] && <span className={`move-mark mark-${marks[i]}`}>{MARK_TEXT[marks[i]!]}</span>}
      </button>
    );

  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push(
      <div className="move-row" key={i}>
        <span className="move-number">{i / 2 + 1}</span>
        {cell(i)}
        {cell(i + 1)}
      </div>,
    );
  }

  return (
    <div className="move-list" ref={listRef}>
      <div className="scoresheet-head">
        <span>#</span>
        <span>{whiteLabel}</span>
        <span>{blackLabel}</span>
      </div>
      {moves.length === 0 ? <p className="move-list-empty">Your moves go here.</p> : rows}
    </div>
  );
}
