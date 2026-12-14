import { describe, it, expect } from 'vitest';
import { parseAmountInput } from './amountInput.js';

describe('parseAmountInput', () => {
  it('rejects a negative amount instead of dropping the sign', () => {
    expect(() => parseAmountInput('-5', 'USD')).toThrow();
    expect(() => parseAmountInput('−5', 'USD')).toThrow(); // unicode minus
    expect(() => parseAmountInput('$ -5.000', 'COP')).toThrow();
  });

  it('rejects zero and empty input', () => {
    expect(() => parseAmountInput('0', 'USD')).toThrow();
    expect(() => parseAmountInput('', 'USD')).toThrow();
    expect(() => parseAmountInput('abc', 'USD')).toThrow();
  });

  it('accepts a currency symbol and grouping, in minor units', () => {
    expect(parseAmountInput('$5', 'USD')).toBe(500);
    expect(parseAmountInput('5.25', 'USD')).toBe(525);
    expect(parseAmountInput('$ 5.000', 'COP')).toBe(5000);
  });
});
