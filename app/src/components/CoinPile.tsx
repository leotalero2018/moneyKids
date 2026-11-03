import { minorDigits } from '@money-kids/shared';
import styles from './CoinPile.module.css';

/** A pile of 1-8 coins that grows with the amount. The number is shown separately. */
export function CoinPile({ amount, currency }: { amount: number; currency: string }) {
  const major = Math.trunc(Math.max(0, amount) / 10 ** minorDigits(currency));
  const count = Math.min(8, Math.max(1, Math.ceil(Math.log10(major + 1) * 2)));
  return (
    <span aria-hidden="true" data-coins={count} className={styles.pile}>
      {Array.from({ length: count }, (_, i) => <span key={i}>🪙</span>)}
    </span>
  );
}
