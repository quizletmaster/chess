import { Chess, type Square } from 'chess.js';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Chessboard,
  defaultPieces,
  type Arrow,
  type PieceDropHandlerArgs,
  type PieceHandlerArgs,
  type SquareHandlerArgs,
} from 'react-chessboard';
import { BOARD_COLORS } from '../config';

export type MoveInput = { from: string; to: string; promotion?: string };

type Props = {
  fen: string;
  orientation: 'white' | 'black';
  /** The color the user may move right now; null makes the board read-only. */
  movableColor: 'w' | 'b' | null;
  lastMove?: { from: string; to: string } | null;
  /** Called with a legal move. Return true if it was played. */
  onMove?: (move: MoveInput) => boolean;
  id?: string;
  /** Arrows to draw, e.g. the engine's best move. */
  arrows?: Arrow[];
  /** Anything to draw on top of the board (animations, result cards). */
  overlay?: ReactNode;
  /** Extra square highlights, e.g. a puzzle hint. */
  highlights?: Record<string, CSSProperties>;
};

const HIGHLIGHT = 'rgba(176, 204, 52, 0.5)';
const SELECTED = 'rgba(120, 166, 30, 0.62)';
const MOVE_DOT = 'radial-gradient(circle, rgba(46, 26, 10, 0.32) 21%, transparent 23%)';
const CAPTURE_RING = 'radial-gradient(circle, transparent 55%, rgba(46, 26, 10, 0.32) 57%)';
const CHECK_GLOW = 'radial-gradient(circle, rgba(255, 30, 30, 0.95) 0%, rgba(230, 20, 20, 0.6) 30%, rgba(200, 0, 0, 0) 72%)';

export function ChessBoard({
  fen,
  orientation,
  movableColor,
  lastMove,
  onMove,
  id = 'board',
  arrows,
  overlay,
  highlights,
}: Props) {
  const position = useMemo(() => new Chess(fen), [fen]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);

  // A new position (or a change of turn) clears any half-made move.
  useEffect(() => {
    setSelected(null);
    setPromotion(null);
  }, [fen, movableColor]);

  const canMove = movableColor !== null && position.turn() === movableColor && !position.isGameOver();

  const legalMovesFrom = (square: string) =>
    canMove ? position.moves({ square: square as Square, verbose: true }) : [];
  const targets = selected ? legalMovesFrom(selected) : [];

  function tryMove(from: string, to: string): boolean {
    const candidates = legalMovesFrom(from).filter((m) => m.to === to);
    setSelected(null);
    if (candidates.length === 0) return false;
    if (candidates.some((m) => m.promotion)) {
      setPromotion({ from, to });
      return false;
    }
    return onMove?.({ from, to }) ?? false;
  }

  function choosePromotion(piece: 'q' | 'r' | 'b' | 'n') {
    if (!promotion) return;
    onMove?.({ ...promotion, promotion: piece });
    setPromotion(null);
  }

  function handleSquareClick({ square, piece }: SquareHandlerArgs) {
    if (promotion) {
      setPromotion(null);
      return;
    }
    if (!canMove) return;
    if (selected) {
      if (square === selected) {
        setSelected(null);
        return;
      }
      if (targets.some((m) => m.to === square)) {
        tryMove(selected, square);
        return;
      }
    }
    const isOwnPiece = piece?.pieceType[0] === movableColor;
    setSelected(isOwnPiece ? (square as Square) : null);
  }

  function handleDrop({ sourceSquare, targetSquare }: PieceDropHandlerArgs) {
    if (!targetSquare || !canMove || sourceSquare === targetSquare) return false;
    return tryMove(sourceSquare, targetSquare);
  }

  function canDragPiece({ piece }: PieceHandlerArgs) {
    return canMove && piece.pieceType[0] === movableColor;
  }

  // Highlights: last move, check, the selected piece, and dots on its legal targets.
  const squareStyles: Record<string, CSSProperties> = {};
  const addStyle = (square: string, style: CSSProperties) => {
    squareStyles[square] = { ...squareStyles[square], ...style };
  };
  if (lastMove) {
    addStyle(lastMove.from, { backgroundColor: HIGHLIGHT });
    addStyle(lastMove.to, { backgroundColor: HIGHLIGHT });
  }
  if (position.inCheck()) {
    const [king] = position.findPiece({ type: 'k', color: position.turn() });
    if (king) addStyle(king, { backgroundImage: CHECK_GLOW });
  }
  for (const [square, style] of Object.entries(highlights ?? {})) addStyle(square, style);
  if (selected) addStyle(selected, { backgroundColor: SELECTED });
  for (const move of targets) {
    addStyle(move.to, { backgroundImage: move.captured ? CAPTURE_RING : MOVE_DOT, cursor: 'pointer' });
  }

  const promoColor = movableColor ?? 'w';

  return (
    <div className="board-frame">
    <div className="board-wrap">
      <Chessboard
        options={{
          id,
          position: fen,
          boardOrientation: orientation,
          squareStyles,
          lightSquareStyle: { backgroundColor: BOARD_COLORS.light },
          darkSquareStyle: { backgroundColor: BOARD_COLORS.dark },
          lightSquareNotationStyle: { color: BOARD_COLORS.dark, fontWeight: 700 },
          darkSquareNotationStyle: { color: BOARD_COLORS.light, fontWeight: 700 },
          alphaNotationStyle: { fontSize: '11px', position: 'absolute', bottom: 1, right: 3, userSelect: 'none' },
          numericNotationStyle: { fontSize: '11px', position: 'absolute', top: 1, left: 3, userSelect: 'none' },
          boardStyle: { borderRadius: '2px', overflow: 'hidden' },
          ...(arrows ? { arrows } : {}),
          animationDurationInMs: 160,
          allowDrawingArrows: true,
          onSquareClick: handleSquareClick,
          onPieceDrop: handleDrop,
          canDragPiece,
        }}
      />
      {promotion && (
        <div className="promotion" role="dialog" aria-label="Choose a piece to promote to">
          <div className="promotion-card">
            <div className="promotion-title">Promote to</div>
            <div className="promotion-options">
              {(['q', 'r', 'b', 'n'] as const).map((p) => {
                const key = `${promoColor}${p.toUpperCase()}`;
                return (
                  <button key={p} type="button" onClick={() => choosePromotion(p)} aria-label={key}>
                    {defaultPieces[key]?.()}
                  </button>
                );
              })}
            </div>
            <button type="button" className="link-button" onClick={() => setPromotion(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {overlay}
    </div>
    </div>
  );
}
