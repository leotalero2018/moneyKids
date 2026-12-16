export const HELPER_CONSENT_VERSION = 1;
export const HELPER_SESSION_SECONDS = 300;
// 5 × 5 minutes = at most 25 minutes a day per kid (raised from 4 on
// 2026-12-15 at the parent's request). Each start
// reserves a full session inside the same transaction that checks the count.
export const HELPER_DAILY_SESSIONS = 5;
/**
 * A conversation attaches to an invoice only if it started this recently
 * before the send. Without a window, an old conversation about a repeatable
 * activity would land on a later, unrelated invoice.
 */
export const HELPER_LINK_WINDOW_HOURS = 24;
export const HELPER_SILENCE_SECONDS = 60;
export const HELPER_MAX_TURNS = 200;
export const HELPER_MAX_TURN_CHARS = 500;

export type HelperTurnWho = 'kid' | 'helper' | 'flag';

export const HELPER_REDIRECT_LINE: Record<'es' | 'en', string> = {
  es: 'eso es importante, cuéntaselo a un adulto que te cuide',
  en: "that's important, tell a grown-up who takes care of you",
};

/** Lowercase, no accents, no apostrophes, punctuation as single spaces. */
const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’‘]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Case-, accent- and punctuation-insensitive "contains" match against either language. */
export function isRedirectLine(text: string): boolean {
  const t = fold(text);
  return Object.values(HELPER_REDIRECT_LINE).some((line) => t.includes(fold(line)));
}

/** 'YYYY-MM-DD' in America/Bogota (UTC-5, no DST). */
export function bogotaDay(at: Date): string {
  return new Date(at.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function turnId(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index >= HELPER_MAX_TURNS) {
    throw new RangeError(`turn index out of range: ${index}`);
  }
  return `t${String(index).padStart(3, '0')}`;
}
