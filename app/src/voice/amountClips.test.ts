import { describe, it, expect } from 'vitest';
import { amountClips, celebrationClips } from './amountClips.js';
import lines from './lines.json';

const table = lines as Record<string, { es?: string; en?: string }>;

function allEmittableIds(): string[] {
  const ids: string[] = [];
  for (let n = 0; n < 100; n++) ids.push(`n${n}`);
  for (let d = 1; d < 10; d++) ids.push(`h${d}`);
  ids.push('h1_exact', 'thousand', 'and');
  for (const c of ['USD', 'COP']) ids.push(`cur_${c}_one`, `cur_${c}_many`);
  ids.push('cents_one', 'cents_many');
  ids.push(
    'home_welcome', 'home_balance_lead', 'new_pick_activity', 'new_pick_price', 'new_photo',
    'new_record', 'new_send', 'sent', 'returned', 'countered', 'parent_message', 'cheer_approved',
    'cheer_generic', 'oops', 'mic_unavailable', 'lead_you_got', 'lead_and', 'went_to_savings',
    'pile_small', 'pile_medium', 'pile_big',
  );
  return ids;
}

describe('amountClips', () => {
  it('composes spoken amounts', () => {
    expect(amountClips(7000, 'COP', 'es')).toEqual(['n7', 'thousand', 'cur_COP_many']);
    expect(amountClips(1, 'COP', 'es')).toEqual(['n1', 'cur_COP_one']);
    expect(amountClips(21000, 'COP', 'es')).toEqual(['n21', 'thousand', 'cur_COP_many']);
    expect(amountClips(100000, 'COP', 'es')).toEqual(['h1_exact', 'thousand', 'cur_COP_many']);
    expect(amountClips(150, 'COP', 'es')).toEqual(['h1', 'n50', 'cur_COP_many']);
    expect(amountClips(1001, 'COP', 'es')).toEqual(['thousand', 'n1', 'cur_COP_many']);
    expect(amountClips(1000, 'COP', 'en')).toEqual(['n1', 'thousand', 'cur_COP_many']);
    expect(amountClips(250, 'USD', 'en')).toEqual(['n2', 'cur_USD_many', 'and', 'n50', 'cents_many']);
    expect(amountClips(101, 'USD', 'en')).toEqual(['n1', 'cur_USD_one', 'and', 'n1', 'cents_one']);
    expect(amountClips(100, 'USD', 'en')).toEqual(['n1', 'cur_USD_one']);
    expect(amountClips(5, 'USD', 'en')).toEqual(['n5', 'cents_many']);
    expect(amountClips(11500, 'USD', 'es')).toEqual(['h1', 'n15', 'cur_USD_many']);
    expect(amountClips(0, 'COP', 'es')).toEqual(['n0', 'cur_COP_many']);
  });
  it('rejects what it cannot say', () => {
    expect(amountClips(1_000_000, 'COP', 'es')).toBeNull();
    expect(amountClips(500, 'EUR', 'en')).toBeNull();
    expect(amountClips(1.5, 'COP', 'es')).toBeNull();
    expect(amountClips(-5, 'COP', 'es')).toBeNull();
  });
});

describe('celebrationClips', () => {
  it('says the net and the savings', () => {
    expect(celebrationClips(7000, 2000, 'COP', 'es')).toEqual(
      ['lead_you_got', 'n7', 'thousand', 'cur_COP_many', 'lead_and', 'n2', 'thousand', 'cur_COP_many', 'went_to_savings']);
  });
  it('falls back to a generic cheer, never a partial number', () => {
    expect(celebrationClips(500, 0, 'EUR', 'en')).toEqual(['cheer_generic']);
    expect(celebrationClips(500, 3.5, 'COP', 'en')).toEqual(['cheer_generic']);
  });
});

describe('lines.json', () => {
  it('has every id in both languages', () => {
    for (const id of allEmittableIds()) {
      expect(table[id]?.es, id).toBeTruthy();
      expect(table[id]?.en, id).toBeTruthy();
    }
  });
});
