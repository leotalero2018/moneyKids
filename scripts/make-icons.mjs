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

mkdirSync(OUT, { recursive: true });
for (const [name, size] of [
  ['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180],
]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(resolve(OUT, name), png);
  console.log(`wrote ${name} (${size}x${size})`);
}
