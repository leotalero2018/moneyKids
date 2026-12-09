// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

// the declarations of the rule whose selector list is exactly `selector`
function blockOf(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[}/])\\s*${esc}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`rule not found: ${selector}`);
  return m[1]!;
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
  root: vars(blockOf(read('./tokens.css'), ':root')),
  '12-16': vars(blockOf(read('./ageModes.css'), ":root[data-age-mode='12-16']")),
};

const modes = [['8-12', tok.root], ['12-16', tok['12-16']]] as const;
const text = ['--c-ink', '--c-ink-soft', '--c-money', '--c-warn', '--c-danger', '--c-learn', '--c-courage', '--c-ideas', '--c-help'];

describe('palette contrast (WCAG AA)', () => {
  it('ink on bg', () => expect(contrast(tok.root['--c-ink'], tok.root['--c-bg'])).toBeGreaterThanOrEqual(4.5));
  it('accent-ink on accent', () => expect(contrast(tok.root['--c-accent-ink'], tok.root['--c-accent'])).toBeGreaterThanOrEqual(4.5));
  it('ink-soft on surface', () => expect(contrast(tok.root['--c-ink-soft'], tok.root['--c-surface'])).toBeGreaterThanOrEqual(4.5));
  it('12-16 ink on bg', () => expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-bg'])).toBeGreaterThanOrEqual(4.5));
  it('12-16 ink on surface', () => expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-surface'])).toBeGreaterThanOrEqual(4.5));

  for (const [mode, t] of modes) {
    for (const name of text) {
      it(`${mode} ${name} text on surface and bg`, () => {
        expect(contrast(t[name], t['--c-surface'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t[name], t['--c-bg'])).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${mode} danger-ink on danger (badge)`, () =>
      expect(contrast(t['--c-danger-ink'], t['--c-danger'])).toBeGreaterThanOrEqual(4.5));
    it(`${mode} accent-ink on accent (button label)`, () =>
      expect(contrast(t['--c-accent-ink'], t['--c-accent'])).toBeGreaterThanOrEqual(4.5));
    it(`${mode} accent as text/edge on surface`, () =>
      expect(contrast(t['--c-accent'], t['--c-surface'])).toBeGreaterThanOrEqual(3));
    it(`${mode} input-border on surface`, () =>
      expect(contrast(t['--c-input-border'], t['--c-surface'])).toBeGreaterThanOrEqual(3));
  }
});
