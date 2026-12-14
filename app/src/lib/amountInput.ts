import { parseMajor } from '@money-kids/shared';

/**
 * A positive amount typed by a parent, in minor units. Throws on anything else.
 *
 * Currency symbols and spaces are tolerated, but a minus sign rejects the
 * input: stripping every non-digit used to turn "-5" into a price of 5.
 */
export function parseAmountInput(text: string, currency: string): number {
  if (/[-−]/.test(text)) throw new Error('amount must be positive');
  // grouping separators are stripped here; parseMajor is deliberately strict
  const minor = parseMajor(text.replace(/[^\d.,]/g, ''), currency);
  if (minor <= 0) throw new Error('amount must be positive');
  return minor;
}
