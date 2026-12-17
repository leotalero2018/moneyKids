// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ACTIVITY_ICONS, ICON_EMOJI, PILLAR_ICON } from './activityIcons.js';

describe('activity icons', () => {
  it('has 52 icons, each with its own emoji', () => {
    expect(ACTIVITY_ICONS).toHaveLength(52);
    expect(new Set(ACTIVITY_ICONS).size).toBe(52);
    for (const id of ACTIVITY_ICONS) expect(ICON_EMOJI[id]).toBeTruthy();
    expect(new Set(Object.values(ICON_EMOJI)).size).toBe(52);
  });
  it('names every icon in Spanish and English, for screen readers', () => {
    for (const lang of ['es', 'en']) {
      const icons = JSON.parse(readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8')).activities.icons;
      expect(Object.keys(icons).sort()).toEqual([...ACTIVITY_ICONS].sort());
    }
  });
  it('maps every pillar to a known icon', () => {
    expect(PILLAR_ICON).toEqual({ learn: 'book', courage: 'lion', ideas: 'bulb', help: 'helping' });
    for (const id of Object.values(PILLAR_ICON)) expect(ACTIVITY_ICONS).toContain(id);
  });
  it('matches the icon list in firestore.rules, in the same order', () => {
    const rules = readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8');
    const listed = /act\(\)\.icon in \[([^\]]+)\]/.exec(rules)![1]!.match(/'([^']+)'/g)!.map((s) => s.slice(1, -1));
    expect(listed).toEqual([...ACTIVITY_ICONS]);
  });
});
