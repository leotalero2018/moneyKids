import { describe, it, expect } from 'vitest';
import { greetingName } from './kidName.js';

describe('greetingName', () => {
  it('greets by a capitalized first name', () => {
    expect(greetingName('leon talero')).toBe('Leon');
    expect(greetingName('  zoe  talero ')).toBe('Zoe');
    expect(greetingName('Ángela')).toBe('Ángela');
    expect(greetingName('élise')).toBe('Élise');
  });
  it('keeps a name it cannot split', () => {
    expect(greetingName('')).toBe('');
    expect(greetingName('Mia')).toBe('Mia');
  });
});
