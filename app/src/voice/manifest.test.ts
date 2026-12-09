// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import lines from './lines.json';

const pub = (p: string) => fileURLToPath(new URL(`../../public/${p}`, import.meta.url));

describe('voice manifest', () => {
  it('has a file on disk for every line in both languages', () => {
    const manifest = JSON.parse(readFileSync(pub('voice/manifest.json'), 'utf8')) as Record<string, string>;
    for (const id of Object.keys(lines)) {
      for (const lang of ['es', 'en']) {
        const entry = manifest[`${lang}/${id}`];
        expect(entry, `${lang}/${id}`).toBeTruthy();
        expect(existsSync(pub(entry as string)), entry).toBe(true);
      }
    }
  });
});
