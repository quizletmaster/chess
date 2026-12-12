/**
 * Chess clock as plain data + pure functions, so it is easy to test and the
 * same logic can move to the server for online games.
 * Times are in milliseconds; `now` is any monotonic timestamp (performance.now()).
 */
export type Side = 'w' | 'b';

export type ClockState = {
  white: number;
  black: number;
  incrementMs: number;
  /** Whose clock is ticking, or null when paused. */
  running: Side | null;
  /** When the running clock was last started. */
  startedAt: number | null;
};

export type TimeControl = { id: string; label: string; kind: string; minutes: number; increment: number };

export const TIME_CONTROLS: TimeControl[] = [
  { id: '1+0', label: '1 min', kind: 'Bullet', minutes: 1, increment: 0 },
  { id: '3+2', label: '3 | 2', kind: 'Blitz', minutes: 3, increment: 2 },
  { id: '5+0', label: '5 min', kind: 'Blitz', minutes: 5, increment: 0 },
  { id: '10+0', label: '10 min', kind: 'Rapid', minutes: 10, increment: 0 },
  { id: '15+10', label: '15 | 10', kind: 'Rapid', minutes: 15, increment: 10 },
  { id: '30+0', label: '30 min', kind: 'Classical', minutes: 30, increment: 0 },
];

export function createClock(minutes: number, incrementSeconds: number): ClockState {
  const base = minutes * 60_000;
  return { white: base, black: base, incrementMs: incrementSeconds * 1000, running: null, startedAt: null };
}

export function remaining(clock: ClockState, side: Side, now: number): number {
  const stored = side === 'w' ? clock.white : clock.black;
  if (clock.running !== side || clock.startedAt === null) return stored;
  return Math.max(0, stored - (now - clock.startedAt));
}

/** Starts `side`'s clock without charging anyone (used after White's first move). */
export function startClock(clock: ClockState, side: Side, now: number): ClockState {
  return { ...clock, running: side, startedAt: now };
}

/**
 * The side whose clock is running has just moved: charge their thinking time,
 * add the increment, and start the opponent's clock.
 */
export function pressClock(clock: ClockState, now: number): ClockState {
  const side = clock.running;
  if (!side) return clock;
  const left = remaining(clock, side, now) + clock.incrementMs;
  const next: Side = side === 'w' ? 'b' : 'w';
  return {
    ...clock,
    white: side === 'w' ? left : clock.white,
    black: side === 'b' ? left : clock.black,
    running: next,
    startedAt: now,
  };
}

export function pauseClock(clock: ClockState, now: number): ClockState {
  if (!clock.running) return clock;
  const side = clock.running;
  const left = remaining(clock, side, now);
  return {
    ...clock,
    white: side === 'w' ? left : clock.white,
    black: side === 'b' ? left : clock.black,
    running: null,
    startedAt: null,
  };
}

/** The side that has run out of time, if any. */
export function flaggedSide(clock: ClockState, now: number): Side | null {
  if (clock.running && remaining(clock, clock.running, now) <= 0) return clock.running;
  return null;
}

/** 65_400 -> "1:05", 9_400 -> "0:09.4" (tenths under 10 seconds, like most chess sites). */
export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 10_000) {
    const tenths = Math.floor(clamped / 100);
    return `0:0${Math.floor(tenths / 10)}.${tenths % 10}`;
  }
  const totalSeconds = Math.floor(clamped / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${ss}` : `${minutes}:${ss}`;
}
