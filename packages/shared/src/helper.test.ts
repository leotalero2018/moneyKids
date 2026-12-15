import { describe, expect, it } from 'vitest';
import { bogotaDay, isRedirectLine, turnId } from './helper.js';

describe('isRedirectLine', () => {
  it('matches the Spanish line, ignoring case and accents', () => {
    expect(isRedirectLine('Eso es IMPORTANTE, cuentaselo a un adulto que te cuide.')).toBe(true);
  });
  it('matches the English line', () => {
    expect(isRedirectLine("That's important, tell a grown-up who takes care of you!")).toBe(true);
  });
  it('matches with a period instead of a comma', () => {
    expect(isRedirectLine('Eso es importante. Cuéntaselo a un adulto que te cuide.')).toBe(true);
  });
  it('matches without the apostrophe', () => {
    expect(isRedirectLine('thats important, tell a grown up who takes care of you')).toBe(true);
  });
  it('does not match ordinary text', () => {
    expect(isRedirectLine('lee el capítulo')).toBe(false);
    expect(isRedirectLine('eso es importante, lee el capítulo')).toBe(false);
  });
});

describe('bogotaDay', () => {
  it('is still the previous day one minute before 05:00 UTC', () => {
    expect(bogotaDay(new Date('2026-12-16T04:59:00Z'))).toBe('2026-12-15');
  });
  it('rolls over at 05:00 UTC', () => {
    expect(bogotaDay(new Date('2026-12-16T05:00:00Z'))).toBe('2026-12-16');
  });
});

describe('turnId', () => {
  it('zero-pads to three digits', () => {
    expect(turnId(0)).toBe('t000');
    expect(turnId(199)).toBe('t199');
  });
  it('throws at the turn cap', () => {
    expect(() => turnId(200)).toThrow();
  });
});
