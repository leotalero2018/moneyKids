import { minorDigits } from './money.js';
import {
  ACTIVITY_ICONS, PILLARS, STARTER_CATALOG, catalogPriceInMinor,
  type ActivityIconId, type Pillar,
} from './catalog.js';

export const IDEAS_CONSENT_VERSION = 1;
export const IDEAS_DAILY_SEARCHES = 10;
export const IDEAS_DAILY_REQUESTS = 3;
export const IDEAS_MAX_PENDING = 3;
export const IDEAS_MIN = 3;
export const IDEAS_MAX = 5;
export const IDEA_TOPIC_MAX = 60;

/**
 * Highest price an idea or approved activity may carry, in minor units. Keeps
 * prices far inside safe integers, so the Admin SDK writes them as Firestore
 * ints (rules' actShapeOk requires `suggestedPrice is int`).
 */
export const MAX_ACTIVITY_PRICE_MINOR = 1_000_000_000;

const TITLE_MAX = 80;
const DESCRIPTION_MAX = 500;

export interface ActivityIdea {
  titleEs: string;
  titleEn: string;
  descriptionEs: string;
  descriptionEn: string;
  category: Pillar;
  icon: ActivityIconId;
  /** minor units of the family currency */
  suggestedPrice: number;
}

interface Range { min: number; median: number; max: number }

export interface PriceContext extends Range {
  byPillar: Partial<Record<Pillar, Range>>;
}

function range(values: number[]): Range {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
  return { min: s[0]!, median, max: s[s.length - 1]! };
}

/** The family's usual price range, overall and per pillar (minor units). */
export function priceContext(
  prices: { category: Pillar; suggestedPrice: number }[], currency: string,
): PriceContext {
  const rows = prices.length > 0
    ? prices
    : STARTER_CATALOG.map((e) => ({
      category: e.category, suggestedPrice: catalogPriceInMinor(e.suggestedMajor, currency),
    }));
  const byPillar: Partial<Record<Pillar, Range>> = {};
  for (const pillar of PILLARS) {
    const of = rows.filter((r) => r.category === pillar).map((r) => r.suggestedPrice);
    if (of.length > 0) byPillar[pillar] = range(of);
  }
  return { ...range(rows.map((r) => r.suggestedPrice)), byPillar };
}

/** The family's usual step: COP to 500 (1000 from 10.000), others to whole major units. */
function roundingStepMajor(major: number, currency: string): number {
  if (currency !== 'COP') return 1;
  return major >= 10000 ? 1000 : 500;
}

/**
 * Clamps to the family's range, then rounds to its usual step. Minor in, minor out.
 * Rounding never lands above the family max: it steps down one step instead,
 * but never below one step (a max smaller than the step keeps the step).
 * Edge cases: a range narrower than one step can land below min, and a max below one step returns one step, above max.
 */
export function clampAndRoundPrice(priceMinor: number, ctx: PriceContext, currency: string): number {
  const unit = 10 ** minorDigits(currency);
  const clamped = Math.min(Math.max(priceMinor, ctx.min), ctx.max);
  const major = clamped / unit;
  const step = roundingStepMajor(major, currency);
  let rounded = Math.max(step, Math.round(major / step) * step);
  if (Math.round(rounded * unit) > ctx.max && rounded - step >= step) rounded -= step;
  return Math.round(rounded * unit);
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function normalizeTitle(s: string): string {
  return fold(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Replaces each whole-word occurrence of any name, ignoring case and accents. */
export function redactNames(text: string, names: string[], replacement: string): string {
  // NFD-stripping of combining marks keeps string length for precomposed Latin
  // letters only if we map per character; do it per code point to stay aligned.
  const chars = Array.from(text);
  const folded = chars.map((c) => fold(c));
  const flat = folded.join('');
  const owner: number[] = [];
  folded.forEach((f, i) => { for (let k = 0; k < f.length; k++) owner.push(i); });
  const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);

  const cut = new Array<boolean>(chars.length).fill(false);
  const starts = new Map<number, number>(); // char index -> end char index (exclusive)
  for (const raw of names) {
    const name = fold(raw.trim());
    if (!name) continue;
    let from = 0;
    for (;;) {
      const at = flat.indexOf(name, from);
      if (at < 0) break;
      from = at + 1;
      const end = at + name.length;
      if (isWord(flat[at - 1]) || isWord(flat[end])) continue;
      const a = owner[at]!;
      const b = owner[end - 1]! + 1;
      if (cut.slice(a, b).some(Boolean)) continue;
      for (let i = a; i < b; i++) cut[i] = true;
      starts.set(a, b);
    }
  }
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const end = starts.get(i);
    if (end !== undefined) { out += replacement; i = end - 1; } else if (!cut[i]) out += chars[i];
  }
  return out;
}

function text(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v : null;
}

export function validateIdea(raw: unknown): ActivityIdea | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const titleEs = text(r.titleEs, TITLE_MAX);
  const titleEn = text(r.titleEn, TITLE_MAX);
  const descriptionEs = text(r.descriptionEs, DESCRIPTION_MAX);
  const descriptionEn = text(r.descriptionEn, DESCRIPTION_MAX);
  if (!titleEs || !titleEn || !descriptionEs || !descriptionEn) return null;
  if (!PILLARS.includes(r.category as Pillar)) return null;
  if (!(ACTIVITY_ICONS as readonly unknown[]).includes(r.icon)) return null;
  const price = r.suggestedPrice;
  if (typeof price !== 'number' || !Number.isSafeInteger(price) || price <= 0
      || price > MAX_ACTIVITY_PRICE_MINOR) return null;
  return {
    titleEs, titleEn, descriptionEs, descriptionEn,
    category: r.category as Pillar, icon: r.icon as ActivityIconId, suggestedPrice: price,
  };
}
