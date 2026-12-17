import { minorDigits } from '@money-kids/shared';

/** An amount with its currency in words: a phone's voice may read "$" as dollars in any country. */
export function spokenMoney(minor: number, currency: string, locale: string): string {
  const digits = minorDigits(currency);
  const major = minor / 10 ** digits;
  const decimals = Number.isInteger(major) ? 0 : digits;
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency, currencyDisplay: 'name',
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  }).format(major);
}
