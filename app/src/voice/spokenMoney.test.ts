import { describe, it, expect } from 'vitest';
import { spokenMoney } from './spokenMoney.js';

describe('spokenMoney', () => {
  it('says the currency in words, and decimals only when there are some', () => {
    expect(spokenMoney(2000, 'COP', 'es-CO')).toMatch(/^2[.,]?000 pesos/);
    expect(spokenMoney(200, 'USD', 'en-US')).toMatch(/^2 US dollars$/);
    expect(spokenMoney(250, 'USD', 'en-US')).toMatch(/^2\.50 US dollars$/);
  });
});
