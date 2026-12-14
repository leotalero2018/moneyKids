import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { CoinPile } from './CoinPile.js';

const coins = (amount: number, unit?: number) =>
  Number(render(<CoinPile amount={amount} currency="COP" unit={unit} />)
    .container.querySelector('[data-coins]')!.getAttribute('data-coins'));

describe('CoinPile', () => {
  it('grows in proportion to the amount when given the family’s small pile', () => {
    // the COP piles 2.000 / 5.000 / 10.000 used to show 7 / 8 / 8 coins
    expect([coins(2000, 2000), coins(5000, 2000), coins(10000, 2000)]).toEqual([2, 5, 10]);
  });

  it('caps a big balance so the pile stays on screen, and shows at least one coin', () => {
    expect(coins(1_000_000, 2000)).toBe(12);
    expect(coins(100, 2000)).toBe(1);
  });
});
