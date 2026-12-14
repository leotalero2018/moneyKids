import { minorDigits } from '@money-kids/shared';
import { Coin } from './Coin.js';
import styles from './CoinPile.module.css';

const MAX_COINS = 12;

/**
 * A pile of coins that grows with the amount. The number is shown separately.
 *
 * With `unit` (the family's small coin pile) the count is proportional: the
 * small pile is 2 coins, so COP 2.000 / 5.000 / 10.000 read 2 / 5 / 10. For a
 * kid who cannot read, the pile is the only sign of value, and the old log
 * scale drew 5.000 and 10.000 identically. Without `unit` it falls back to
 * that log scale.
 */
export function CoinPile({ amount, currency, unit }: { amount: number; currency: string; unit?: number }) {
  const safe = Math.max(0, amount);
  const count = unit && unit > 0
    ? Math.min(MAX_COINS, Math.max(1, Math.round((2 * safe) / unit)))
    : Math.min(8, Math.max(1, Math.ceil(Math.log10(Math.trunc(safe / 10 ** minorDigits(currency)) + 1) * 2)));
  return (
    <span aria-hidden="true" data-coins={count} className={styles.pile}>
      {Array.from({ length: count }, (_, i) => <Coin key={i} />)}
    </span>
  );
}
