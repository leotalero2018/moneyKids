import { minorDigits } from '@money-kids/shared';

export type VoiceLang = 'es' | 'en';

const SUPPORTED = new Set(['USD', 'COP']);

/** Clips for 0 < n < 1_000_000. */
function words(n: number, lang: VoiceLang): string[] {
  const out: string[] = [];
  if (n >= 1000) {
    const t = Math.floor(n / 1000);
    // Spanish says "mil", not "un mil"
    if (!(lang === 'es' && t === 1)) out.push(...words(t, lang));
    out.push('thousand');
    n %= 1000;
    if (n === 0) return out;
  }
  const d = Math.floor(n / 100);
  if (d > 0) out.push(n === 100 ? 'h1_exact' : `h${d}`);
  const rest = n % 100;
  if (rest > 0) out.push(`n${rest}`);
  return out;
}

/** Spoken clip ids for an amount, or null when it cannot be said whole. */
export function amountClips(minor: number, currency: string, lang: VoiceLang): string[] | null {
  if (!SUPPORTED.has(currency)) return null;
  if (!Number.isInteger(minor) || minor < 0) return null;
  const unit = 10 ** minorDigits(currency);
  const major = Math.trunc(minor / unit);
  const cents = minor % unit;
  if (major > 999_999) return null;

  const out: string[] = [];
  if (major > 0 || cents === 0) {
    out.push(...(major === 0 ? ['n0'] : words(major, lang)));
    out.push(`cur_${currency}_${major === 1 ? 'one' : 'many'}`);
  }
  if (cents > 0) {
    if (major > 0) out.push('and');
    out.push(...words(cents, lang), cents === 1 ? 'cents_one' : 'cents_many');
  }
  return out;
}

export function celebrationClips(
  net: number, savings: number, currency: string, lang: VoiceLang,
): string[] {
  const netClips = amountClips(net, currency, lang);
  if (!netClips) return ['cheer_generic'];
  if (!(savings > 0)) return ['lead_you_got', ...netClips];
  const savingsClips = amountClips(savings, currency, lang);
  if (!savingsClips) return ['cheer_generic'];
  return ['lead_you_got', ...netClips, 'lead_and', ...savingsClips, 'went_to_savings'];
}
