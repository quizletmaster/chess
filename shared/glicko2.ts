/**
 * Glicko-2 ratings (Mark Glickman, http://www.glicko.net/glicko/glicko2.pdf),
 * updated after every game, as Lichess does. Used by the server, the artifact
 * build and puzzles alike.
 */
export type Glicko = { rating: number; rd: number; vol: number };

export const DEFAULT_GLICKO: Glicko = { rating: 1500, rd: 350, vol: 0.06 };

const SCALE = 173.7178;
const TAU = 0.5;
const MIN_RD = 45;
const MAX_RD = 350;
const MIN_RATING = 400;

/** A rating is "provisional" (shown with a ?) until enough games pin it down. */
export const isProvisional = (rd: number) => rd > 110;

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number) => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/**
 * Updates `player` after games against `results` (score 1 = win, 0.5 = draw, 0 = loss).
 * With no results, only the rating deviation grows (time without games).
 */
export function glickoUpdate(player: Glicko, results: { opponent: Glicko; score: number }[]): Glicko {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.vol;

  if (results.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    return { ...player, rd: Math.min(MAX_RD, phiStar * SCALE) };
  }

  let vInv = 0;
  let deltaSum = 0;
  for (const { opponent, score } of results) {
    const muJ = (opponent.rating - 1500) / SCALE;
    const phiJ = opponent.rd / SCALE;
    const e = expected(mu, muJ, phiJ);
    vInv += g(phiJ) ** 2 * e * (1 - e);
    deltaSum += g(phiJ) * (score - e);
  }
  const v = 1 / vInv;
  const delta = v * deltaSum;

  // New volatility (Illinois algorithm, step 5 of the paper).
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k += 1;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * deltaSum;

  return {
    rating: Math.max(MIN_RATING, newMu * SCALE + 1500),
    rd: Math.min(MAX_RD, Math.max(MIN_RD, newPhi * SCALE)),
    vol: newSigma,
  };
}

/** New ratings for both players after one game. `result` is from White's side. */
export function rateGame(white: Glicko, black: Glicko, result: '1-0' | '0-1' | '1/2-1/2') {
  const whiteScore = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  return {
    white: glickoUpdate(white, [{ opponent: black, score: whiteScore }]),
    black: glickoUpdate(black, [{ opponent: white, score: 1 - whiteScore }]),
  };
}

/** Rating for showing: whole number, with "?" while provisional. */
export function formatRating(r: { rating: number; rd: number }) {
  return `${Math.round(r.rating)}${isProvisional(r.rd) ? '?' : ''}`;
}
