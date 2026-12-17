import { describe, it, expect } from 'vitest';
import { PUNISH_REASONS, validatePunishReason } from './punishment.js';

describe('validatePunishReason', () => {
  it('accepts exactly the fixed reasons', () => {
    expect(PUNISH_REASONS).toEqual(['hit', 'shout', 'mess', 'ignored', 'lie', 'other']);
    for (const r of PUNISH_REASONS) expect(validatePunishReason(r)).toBe(r);
  });
  it('refuses anything else', () => {
    for (const bad of [undefined, null, '', 'HIT', 'toString', 1, ['hit']]) {
      expect(() => validatePunishReason(bad)).toThrow(/reason/);
    }
  });
});
