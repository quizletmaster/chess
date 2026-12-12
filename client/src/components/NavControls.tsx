import { useEffect } from 'react';

type Props = {
  ply: number;
  maxPly: number;
  onChange: (ply: number) => void;
  onFlip?: () => void;
};

/** First / previous / next / last buttons for stepping through a game, plus arrow-key support. */
export function NavControls({ ply, maxPly, onChange, onFlip }: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowLeft') onChange(Math.max(0, ply - 1));
      else if (e.key === 'ArrowRight') onChange(Math.min(maxPly, ply + 1));
      else if (e.key === 'ArrowUp') onChange(0);
      else if (e.key === 'ArrowDown') onChange(maxPly);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ply, maxPly, onChange]);

  return (
    <div className="nav-controls">
      {onFlip && (
        <button type="button" className="icon-button" onClick={onFlip} title="Flip board" aria-label="Flip board">
          ⇅
        </button>
      )}
      <button type="button" className="icon-button" onClick={() => onChange(0)} disabled={ply === 0} title="First move" aria-label="First move">
        «
      </button>
      <button type="button" className="icon-button" onClick={() => onChange(ply - 1)} disabled={ply === 0} title="Previous move" aria-label="Previous move">
        ‹
      </button>
      <button type="button" className="icon-button" onClick={() => onChange(ply + 1)} disabled={ply >= maxPly} title="Next move" aria-label="Next move">
        ›
      </button>
      <button type="button" className="icon-button" onClick={() => onChange(maxPly)} disabled={ply >= maxPly} title="Last move" aria-label="Last move">
        »
      </button>
    </div>
  );
}
