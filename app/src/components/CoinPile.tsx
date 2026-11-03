import { minorDigits } from '@money-kids/shared';

/** A pile of 1-8 coins that grows with the amount. The number is shown separately. */
export function CoinPile({ amount, currency }: { amount: number; currency: string }) {
  const major = Math.trunc(Math.max(0, amount) / 10 ** minorDigits(currency));
  const count = Math.min(8, Math.max(1, Math.ceil(Math.log10(major + 1) * 2)));
  return (
    <span aria-hidden="true" data-coins={count} style={{ display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '8rem', fontSize: '1.5rem' }}>
      {Array.from({ length: count }, (_, i) => <span key={i}>🪙</span>)}
    </span>
  );
}
