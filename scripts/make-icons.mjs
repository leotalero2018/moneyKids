/**
 * Generates the PWA icons by rasterizing app/public/logo-mark.svg.
 *
 * The first version wrote raw PNG bytes by hand because nothing here could
 * rasterize SVG (ImageMagick is absent and sips cannot read SVG). The Piggy
 * Pop logo is a real illustration, so this now uses @resvg/resvg-js, a
 * prebuilt-binary SVG renderer that needs no system libraries. Run with
 * `node scripts/make-icons.mjs` after editing logo-mark.svg and commit the PNGs.
 * The install prompt is refused outright if the 192 and 512 icons are missing.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../app/public');
const svg = readFileSync(resolve(OUT, 'logo-mark.svg'), 'utf8');

// Maskable icons and the iOS touch icon must be opaque to the edges (the OS
// applies its own mask or fills transparency with black), so those are
// rendered from a variant whose background is a full-bleed square. Only the
// 'any' icons keep the rounded corners.
const fullBleed = svg.replace(/(<rect width="512" height="512") rx="112"/, '$1');
if (fullBleed === svg) throw new Error('logo-mark.svg background rect not found');

mkdirSync(OUT, { recursive: true });
for (const [name, size, source] of [
  ['icon-512.png', 512, svg],
  ['icon-192.png', 192, svg],
  ['icon-512-maskable.png', 512, fullBleed],
  ['apple-touch-icon.png', 180, fullBleed],
]) {
  const png = new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(resolve(OUT, name), png);
  console.log(`wrote ${name} (${size}x${size})`);
}
