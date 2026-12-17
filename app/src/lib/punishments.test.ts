import { describe, it, expect } from 'vitest';
import { PUNISH_REASONS } from '@money-kids/shared';
import { knownReason, nextNotice, REASON_PICTURE, type PunishmentEntry } from './punishments.js';

const took = (id: string, day: number): PunishmentEntry =>
  ({ id, type: 'punishment', amount: 2000, reason: 'hit', at: new Date(2026, 11, day) });
const back = (of: string, day: number): PunishmentEntry =>
  ({ id: `undo_${of}`, type: 'punishment-undo', amount: 2000, undoes: of, at: new Date(2026, 11, day) });

describe('reasons', () => {
  it('each has its own picture; an unknown one is null', () => {
    expect(new Set(PUNISH_REASONS.map((r) => REASON_PICTURE[r])).size).toBe(PUNISH_REASONS.length);
    expect(knownReason('lie')).toBe('lie');
    for (const bad of ['xyz', undefined, null, 'toString']) expect(knownReason(bad)).toBeNull();
  });
});

describe('nextNotice', () => {
  it('oldest unseen first, whatever order they come in', () => {
    const entries = [took('b', 12), took('a', 10), took('c', 14)];
    expect(nextNotice(entries, [])?.id).toBe('a');
    expect(nextNotice(entries, ['a'])?.id).toBe('b');
    expect(nextNotice(entries, ['a', 'b', 'c'])).toBeNull();
    expect(nextNotice([], [])).toBeNull();
  });
  it('returned before the kid saw it: nothing to say', () => {
    expect(nextNotice([took('a', 10), back('a', 11)], [])).toBeNull();
  });
  it('returned while the card was open, before Entendido: the good news too', () => {
    expect(nextNotice([took('a', 10), back('a', 11)], [], ['a'])?.id).toBe('undo_a');
    expect(nextNotice([took('a', 10), back('a', 11)], ['undo_a'], ['a'])).toBeNull();
  });
  it('returned after the kid saw it: the good news', () => {
    expect(nextNotice([took('a', 10), back('a', 11)], ['a'])?.id).toBe('undo_a');
    expect(nextNotice([took('a', 10), back('a', 11)], ['a', 'undo_a'])).toBeNull();
  });
});
