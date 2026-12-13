/**
 * Game sounds, synthesized with the Web Audio API (no audio files).
 * - move / capture: a short wooden knock
 * - ringtone: a little bell melody when an opponent is found or a challenge arrives
 * - win / loss / draw: a short jingle at the end of a game
 * Browsers only allow audio after the viewer interacts with the page, so the
 * audio context is created on the first click or key press.
 */
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'knightly.sound';
let ctx: AudioContext | null = null;
let muted = readMuted();
const listeners = new Set<() => void>();

function readMuted() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'off';
  } catch {
    return false;
  }
}

function unlock() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
}

function audio(): AudioContext | null {
  if (muted || !ctx || ctx.state !== 'running') return null;
  return ctx;
}

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? 'off' : 'on');
  } catch {
    // ignore
  }
  if (!value) unlock();
  listeners.forEach((l) => l());
}

export function useMuted() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => muted,
  );
}

/** A bell-like note: a sine with a quiet octave partial and a fast decay. */
function bell(a: AudioContext, freq: number, at: number, length = 0.9, gain = 0.22) {
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  out.gain.exponentialRampToValueAtTime(0.0001, at + length);
  out.connect(a.destination);
  for (const [mult, level] of [
    [1, 1],
    [2.01, 0.28],
    [3.98, 0.08],
  ]) {
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    g.gain.value = level;
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

const note = (name: string) => {
  const names: Record<string, number> = { C: 0, 'C#': 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
  const m = /^([A-G][#b]?)(\d)$/.exec(name)!;
  const midi = 12 * (Number(m[2]) + 1) + names[m[1]];
  return 440 * 2 ** ((midi - 69) / 12);
};

function melody(notes: [string, number, number?][], gain = 0.2) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.02;
  for (const [n, offset, length] of notes) bell(a, note(n), t + offset, length ?? 0.8, gain);
}

/** A piece set down on a wooden board. Captures are a little heavier. */
export function playMove(capture = false) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const len = 0.06;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = capture ? 620 : 1150;
  filter.Q.value = capture ? 3 : 5;
  const g = a.createGain();
  g.gain.value = capture ? 1.3 : 0.9;
  src.connect(filter).connect(g).connect(a.destination);
  src.start(t);
  if (capture) {
    // A second, softer knock: the captured piece leaving the board.
    const src2 = a.createBufferSource();
    src2.buffer = buffer;
    const filter2 = a.createBiquadFilter();
    filter2.type = 'bandpass';
    filter2.frequency.value = 900;
    filter2.Q.value = 4;
    const g2 = a.createGain();
    g2.gain.value = 0.45;
    src2.connect(filter2).connect(g2).connect(a.destination);
    src2.start(t + 0.045);
  }
}

/** The little ringtone: an opponent was found, or a challenge came in. */
export function playRingtone() {
  melody(
    [
      ['E6', 0],
      ['G6', 0.11],
      ['C7', 0.22, 0.5],
      ['E6', 0.62],
      ['G6', 0.73],
      ['C7', 0.84, 0.9],
    ],
    0.16,
  );
}

export function playGameEnd(outcome: 'win' | 'loss' | 'draw') {
  if (outcome === 'win') {
    melody([
      ['C5', 0],
      ['E5', 0.12],
      ['G5', 0.24],
      ['C6', 0.38, 1.4],
      ['G5', 0.38, 1.2],
    ]);
  } else if (outcome === 'loss') {
    melody(
      [
        ['G4', 0],
        ['Eb4', 0.2],
        ['C4', 0.42, 1.3],
      ],
      0.18,
    );
  } else {
    melody([
      ['E5', 0],
      ['A4', 0.2, 1.1],
    ]);
  }
}

/** A soft low note for a wrong puzzle move. */
export function playWrong() {
  melody(
    [
      ['D4', 0, 0.35],
      ['C#4', 0.1, 0.45],
    ],
    0.12,
  );
}
