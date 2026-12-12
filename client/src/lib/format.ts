import { useEffect } from 'react';
import { APP_NAME } from '../config';
import { getLevel } from '../engine/levels';
import type { GameSummary } from './api';

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : `${APP_NAME} — Play chess online`;
  }, [title]);
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatTimeControl(tc: string) {
  if (tc === 'none') return 'No clock';
  const [minutes, increment] = tc.split('+');
  return increment === '0' ? `${minutes} min` : `${minutes} | ${increment}`;
}

export function engineLabel(level: number) {
  const l = getLevel(level);
  return `Stockfish Lv ${l.level} · ${l.name}`;
}

/** Display name for one side of a game: the username, or the engine. */
export function sideName(game: GameSummary, side: 'white' | 'black') {
  const player = game[side];
  if (player) return player.username;
  return game.engineLevel ? engineLabel(game.engineLevel) : 'Unknown';
}

/** The game's result for `username`: win, loss or draw. */
export function outcomeFor(game: GameSummary, username: string): 'win' | 'loss' | 'draw' {
  if (game.result === '1/2-1/2') return 'draw';
  const isWhite = game.white?.username.toLowerCase() === username.toLowerCase();
  const whiteWon = game.result === '1-0';
  return isWhite === whiteWon ? 'win' : 'loss';
}

export function moveCount(plyCount: number) {
  return Math.ceil(plyCount / 2);
}
