import { minorDigits } from '@money-kids/shared';

/** Three pile sizes a kid taps to build an amount; all integer minor units. */
export interface CoinPiles { small: number; medium: number; big: number }

/** Same ceiling as the rest of the app's money inputs; keeps sums far from MAX_SAFE_INTEGER. */
export const MAX_PILE_MINOR = 100_000_000;

/**
 * USD and COP are explicit because 1/3/5 major units is meaningless in COP
 * (about 1 US cent per peso); everything else scales 1/3/5 by its minor digits.
 */
export function defaultCoinPiles(currency: string): CoinPiles {
  if (currency === 'USD') return { small: 100, medium: 300, big: 500 };
  if (currency === 'COP') return { small: 2000, medium: 5000, big: 10000 };
  const [small, medium, big] = [1, 3, 5].map((m) => m * 10 ** minorDigits(currency)) as [number, number, number];
  return { small, medium, big };
}

/** Closed map of positive integers, strictly increasing, each within the cap. */
export function isValidCoinPiles(value: unknown): value is CoinPiles {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 3 || !['small', 'medium', 'big'].every((k) => keys.includes(k))) return false;
  const { small, medium, big } = value as Record<string, unknown>;
  if (![small, medium, big].every((n) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_PILE_MINOR)) {
    return false;
  }
  return (small as number) < (medium as number) && (medium as number) < (big as number);
}

/** Old families have no `coinPiles`; a corrupt stored value is treated the same. */
export function coinPilesFor(family: { currency: string; coinPiles?: unknown }): CoinPiles {
  return isValidCoinPiles(family.coinPiles) ? family.coinPiles : defaultCoinPiles(family.currency);
}
