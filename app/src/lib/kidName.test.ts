import { describe, it, expect } from 'vitest';
import { displayName, greetingName } from './kidName.js';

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

describe('displayName', () => {
  it('capitalizes every word and keeps the rest', () => {
    expect(displayName('leon talero')).toBe('Leon Talero');
    expect(displayName('  zoe   de la cruz ')).toBe('Zoe De La Cruz');
    expect(displayName('Mia')).toBe('Mia');
  });
});
