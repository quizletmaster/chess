// Turns the artifact build (dist-artifact/) into one self-contained index.html:
// the CSS and JavaScript bundles are inlined, and the page gets the metadata
// Claude artifacts use. The Stockfish files stay beside it in stockfish/.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist-artifact');
let html = readFileSync(path.join(dist, 'index.html'), 'utf8');

let script = '';
html = html.replace(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>\s*/, (_, file) => {
  script = readFileSync(path.join(dist, file), 'utf8');
  return '';
});
let cssFile = '';
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/, (_, file) => {
  cssFile = file;
  // Font URLs in the CSS are relative to assets/; once inlined they're relative to the page.
  const css = readFileSync(path.join(dist, file), 'utf8').replace(/url\(\.\//g, () => 'url(./assets/');
  return `<style>\n${css}\n</style>`;
});
if (!script) throw new Error('Could not find the JavaScript bundle in index.html');

const search =
  'A chess club in one page: play people online with ratings, challenge friends, take on Stockfish at eight levels, ' +
  'solve puzzles and review games with an engine. Walnut board, handwritten scoresheet, dark club-room look. ' +
  'Like an online chess site.';

html = html
  .replace(/<title>[^<]*<\/title>/, () => `<title>Knightly chess</title>\n    <meta name="claude:search" content="${search}" />`)
  .replace('<div id="root"></div>', '<div id="root"><p style="padding:2rem;color:#a8a49c;font:16px system-ui">Setting up the board…</p></div>')
  // Inline the bundle as the last thing in <body>. Escape any "</script" inside it.
  // (Function replacements, so "$" sequences in the code aren't treated as patterns.)
  .replace('</body>', () => `<script type="module">\n${script.replace(/<\/script/gi, () => '<\\/script')}\n</script>\n</body>`);

writeFileSync(path.join(dist, 'index.html'), html);
// The JS and CSS are now inside index.html; keep only the font files in assets/.
for (const f of readdirSync(path.join(dist, 'assets'))) {
  if (/\.(js|css|map)$/.test(f)) rmSync(path.join(dist, 'assets', f));
}
console.log(`[inline-artifact] wrote dist-artifact/index.html (${Math.round(html.length / 1024)} KB)`);
