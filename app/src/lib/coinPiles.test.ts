import { describe, it, expect } from 'vitest';
import { defaultCoinPiles, isValidCoinPiles, coinPilesFor, MAX_PILE_MINOR } from './coinPiles.js';

describe('defaultCoinPiles', () => {
  it('uses explicit USD and COP defaults', () => {
    expect(defaultCoinPiles('USD')).toEqual({ small: 100, medium: 300, big: 500 });
    expect(defaultCoinPiles('COP')).toEqual({ small: 2000, medium: 5000, big: 10000 });
  });
  it('scales 1/3/5 major units by minorDigits for other currencies', () => {
    expect(defaultCoinPiles('EUR')).toEqual({ small: 100, medium: 300, big: 500 });
    expect(defaultCoinPiles('CLP')).toEqual({ small: 1, medium: 3, big: 5 });
  });
});

describe('isValidCoinPiles', () => {
  it('accepts strictly increasing positive integers', () => {
    expect(isValidCoinPiles({ small: 1, medium: 2, big: 3 })).toBe(true);
  });
  it('rejects bad shapes and values', () => {
    expect(isValidCoinPiles({ small: 2, medium: 2, big: 3 })).toBe(false);
    expect(isValidCoinPiles({ small: 0, medium: 2, big: 3 })).toBe(false);
    expect(isValidCoinPiles({ small: 1.5, medium: 2, big: 3 })).toBe(false);
    expect(isValidCoinPiles({ small: 1, medium: 2, big: MAX_PILE_MINOR + 1 })).toBe(false);
    expect(isValidCoinPiles({ small: 1, medium: 2, big: 3, huge: 4 })).toBe(false);
    expect(isValidCoinPiles(null)).toBe(false);
    expect(isValidCoinPiles('x')).toBe(false);
  });
});

describe('coinPilesFor', () => {
  it('falls back to the currency default', () => {
    expect(coinPilesFor({ currency: 'COP' })).toEqual(defaultCoinPiles('COP'));
    expect(coinPilesFor({ currency: 'COP', coinPiles: { small: 9, medium: 1, big: 2 } }))
      .toEqual(defaultCoinPiles('COP'));
  });
  it('uses a valid stored value', () => {
    const stored = { small: 1, medium: 2, big: 3 };
    expect(coinPilesFor({ currency: 'COP', coinPiles: stored })).toEqual(stored);
  });
});
