// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

function blockOf(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) return '';
  return css.slice(start, css.indexOf('}', start));
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string | undefined, b: string | undefined) => {
  if (!a || !b) return 0;
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const tok = {
  root: vars(blockOf(read('./tokens.css'), ':root {')),
  '12-16': vars(blockOf(read('./ageModes.css'), ":root[data-age-mode='12-16']")),
};

describe('palette contrast (WCAG AA)', () => {
  it('ink on bg', () => expect(contrast(tok.root['--c-ink'], tok.root['--c-bg'])).toBeGreaterThanOrEqual(4.5));
  it('accent-ink on accent', () => expect(contrast(tok.root['--c-accent-ink'], tok.root['--c-accent'])).toBeGreaterThanOrEqual(4.5));
  it('ink-soft on surface', () => expect(contrast(tok.root['--c-ink-soft'], tok.root['--c-surface'])).toBeGreaterThanOrEqual(4.5));
  it('12-16 ink on bg', () => expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-bg'])).toBeGreaterThanOrEqual(4.5));
  it('12-16 ink on surface', () => expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-surface'])).toBeGreaterThanOrEqual(4.5));
});
