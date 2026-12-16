import { describe, it, expect } from 'vitest';
import type { Pillar } from './catalog.js';
import { offeredActivities, type OfferedActivity } from './offered.js';

const act = (id: string, category: Pillar, suggestedPrice: number, repeatable = true): OfferedActivity => ({
  id, category, suggestedPrice, repeatable, titleEs: id, titleEn: id, descriptionEs: '', descriptionEn: '',
});
const ids = (list: OfferedActivity[]) => list.map((a) => a.id);

describe('offeredActivities', () => {
  it('drops a one-time activity once approved, not while it only waits', () => {
    const list = [act('once', 'help', 1, false), act('again', 'help', 2)];
    expect(ids(offeredActivities(list, [{ status: 'sent', activityId: 'once' }]))).toEqual(['once', 'again']);
    expect(ids(offeredActivities(list, [
      { status: 'approved', activityId: 'once' }, { status: 'approved', activityId: 'again' },
    ]))).toEqual(['again']);
  });

  it('goes by pillar, then cheapest first; an unknown pillar goes last', () => {
    const list = [act('odd', 'chores' as Pillar, 1), act('help', 'help', 1), act('dear', 'learn', 9), act('cheap', 'learn', 2)];
    expect(ids(offeredActivities(list, []))).toEqual(['cheap', 'dear', 'help', 'odd']);
  });
});
