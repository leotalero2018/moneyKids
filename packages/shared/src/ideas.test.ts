import { describe, it, expect } from 'vitest';
import {
  priceContext, clampAndRoundPrice, normalizeTitle, redactNames, validateIdea,
  catalogPriceInMinor, MAX_ACTIVITY_PRICE_MINOR, IDEAS_CONSENT_VERSION, IDEAS_DAILY_SEARCHES, IDEAS_DAILY_REQUESTS,
  IDEAS_MAX_PENDING, IDEAS_MIN, IDEAS_MAX, IDEA_TOPIC_MAX,
} from './index.js';

// COP has no minor digits in this repo (minorDigits('COP') === 0): minor === pesos.
const idea = {
  titleEs: 'Dibuja un dinosaurio', titleEn: 'Draw a dinosaur',
  descriptionEs: 'Dibuja y cuéntame.', descriptionEn: 'Draw and tell me.',
  category: 'ideas', icon: 'paint', suggestedPrice: 5000,
};

describe('constants', () => {
  it('has the agreed values', () => {
    expect([IDEAS_CONSENT_VERSION, IDEAS_DAILY_SEARCHES, IDEAS_DAILY_REQUESTS,
      IDEAS_MAX_PENDING, IDEAS_MIN, IDEAS_MAX, IDEA_TOPIC_MAX]).toEqual([1, 10, 3, 3, 3, 5, 60]);
  });
});

describe('priceContext', () => {
  it('gives min/median/max and byPillar', () => {
    const ctx = priceContext([
      { category: 'learn', suggestedPrice: 2000 },
      { category: 'learn', suggestedPrice: 8000 },
      { category: 'help', suggestedPrice: 5000 },
    ], 'COP');
    expect(ctx.min).toBe(2000);
    expect(ctx.median).toBe(5000);
    expect(ctx.max).toBe(8000);
    expect(ctx.byPillar.learn).toEqual({ min: 2000, median: 5000, max: 8000 });
    expect(ctx.byPillar.help).toEqual({ min: 5000, median: 5000, max: 5000 });
    expect(ctx.byPillar.ideas).toBeUndefined();
  });
  it('falls back to the scaled starter catalog when empty', () => {
    const ctx = priceContext([], 'COP');
    expect(ctx.min).toBe(catalogPriceInMinor(3, 'COP'));
    expect(ctx.max).toBe(catalogPriceInMinor(8, 'COP'));
    expect(ctx.byPillar.help?.min).toBe(catalogPriceInMinor(3, 'COP'));
  });
  it('scales the fallback for USD', () => {
    const ctx = priceContext([], 'USD');
    expect(ctx.min).toBe(300);
    expect(ctx.max).toBe(800);
  });
});

describe('clampAndRoundPrice', () => {
  const ctx = priceContext([
    { category: 'learn', suggestedPrice: 2000 },
    { category: 'learn', suggestedPrice: 5000 },
    { category: 'learn', suggestedPrice: 8000 },
  ], 'COP');
  it('clamps above max and below min', () => {
    expect(clampAndRoundPrice(90000, ctx, 'COP')).toBe(8000);
    expect(clampAndRoundPrice(10, ctx, 'COP')).toBe(2000);
  });
  it('rounds COP to 500 below 10.000 and to 1000 from 10.000', () => {
    expect(clampAndRoundPrice(7300, ctx, 'COP')).toBe(7500);
    const wide = { ...ctx, max: 50000 };
    expect(clampAndRoundPrice(12400, wide, 'COP')).toBe(12000);
    expect(clampAndRoundPrice(12600, wide, 'COP')).toBe(13000);
  });
  it('rounds other currencies to whole major units', () => {
    const usd = priceContext([], 'USD');
    expect(clampAndRoundPrice(460, usd, 'USD')).toBe(500);
  });
  it('never rounds above the family max: steps down one rounding step', () => {
    const tight = { ...ctx, max: 12700 };
    expect(clampAndRoundPrice(12600, tight, 'COP')).toBe(12000);
    expect(clampAndRoundPrice(99999, { ...ctx, max: 9800 }, 'COP')).toBe(9500);
    const usd = { ...priceContext([], 'USD'), max: 450 };
    expect(clampAndRoundPrice(460, usd, 'USD')).toBe(400);
  });
  it('keeps at least one rounding step even when the max is below it', () => {
    expect(clampAndRoundPrice(300, { ...ctx, min: 100, max: 300 }, 'COP')).toBe(500);
  });
  it('always returns a positive integer', () => {
    const p = clampAndRoundPrice(1, priceContext([{ category: 'help', suggestedPrice: 1 }], 'COP'), 'COP');
    expect(Number.isInteger(p) && p > 0).toBe(true);
  });
});

describe('normalizeTitle', () => {
  it('lowercases, strips accents and punctuation, squeezes spaces', () => {
    expect(normalizeTitle('¡Dibuja  un Dinosaurio!')).toBe('dibuja un dinosaurio');
    expect(normalizeTitle('  Cañón, ÁRBOL ')).toBe('canon arbol');
  });
});

describe('redactNames', () => {
  it('replaces whole words only', () => {
    expect(redactNames('Pasear a Luna con Mia', ['Mia'], 'el niño')).toBe('Pasear a Luna con el niño');
    expect(redactNames('Viaje a Miami', ['Mia'], 'x')).toBe('Viaje a Miami');
  });
  it('is case and accent insensitive', () => {
    expect(redactNames('Hola JOSÉ y jose', ['José'], 'X')).toBe('Hola X y X');
  });
  it('ignores empty names and regex characters', () => {
    expect(redactNames('a (b) c', ['', '(b)'], 'X')).toBe('a (b) c'.replace('(b)', 'X'));
  });
});

describe('validateIdea', () => {
  it('accepts a full idea', () => {
    expect(validateIdea(idea)).toEqual(idea);
  });
  it.each([
    ['icon not in set', { icon: 'rocket' }],
    ['title too long', { titleEs: 'a'.repeat(81) }],
    ['price 0', { suggestedPrice: 0 }],
    ['price 1.5', { suggestedPrice: 1.5 }],
    ['price 2**53 (not a safe integer)', { suggestedPrice: 2 ** 53 }],
    ['price 1e20', { suggestedPrice: 1e20 }],
    ['price over the cap', { suggestedPrice: 1_000_000_001 }],
    ['category sports', { category: 'sports' }],
    ['missing titleEn', { titleEn: undefined }],
  ])('rejects %s', (_n, patch) => {
    expect(validateIdea({ ...idea, ...patch })).toBeNull();
  });
  it('accepts a price at the cap', () => {
    expect(MAX_ACTIVITY_PRICE_MINOR).toBe(1_000_000_000);
    expect(validateIdea({ ...idea, suggestedPrice: MAX_ACTIVITY_PRICE_MINOR })?.suggestedPrice)
      .toBe(MAX_ACTIVITY_PRICE_MINOR);
  });
  it('rejects non-objects', () => {
    expect(validateIdea(null)).toBeNull();
    expect(validateIdea('x')).toBeNull();
  });
});
