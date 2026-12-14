/** The site's name. Change it here to rebrand everywhere. */
export const APP_NAME = 'Knightly';

/** Board colors: maple and walnut. */
export const BOARD_COLORS = {
  light: '#ead3ae',
  dark: '#b3804f',
};

/**
 * True for the Claude artifact build (`npm run build:artifact`). That build has
 * no Node server: Claude sign-in replaces accounts and games are kept in the
 * artifact's own database.
 */
export const IS_ARTIFACT = import.meta.env.MODE === 'artifact';

/**
 * True for the GitHub Pages build (`npm run build:pages`): a static site with no
 * server, so games and puzzle progress are kept in the browser and there is no
 * online play.
 */
export const IS_PAGES = import.meta.env.MODE === 'pages';

/** Whether online play is possible in this build. */
export const HAS_ONLINE = !IS_PAGES;

/** Where the Stockfish worker files are served from. */
export const ENGINE_BASE = IS_ARTIFACT || IS_PAGES ? 'stockfish/' : '/stockfish/';

/** Link to a player's profile page. */
export function profilePath(username: string) {
  return IS_ARTIFACT || IS_PAGES ? '/u/me' : `/u/${encodeURIComponent(username)}`;
}
