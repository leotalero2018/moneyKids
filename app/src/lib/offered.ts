import { PILLARS, type Pillar } from './catalog.js';

/** An active activity, as a kid is offered it. */
export interface OfferedActivity {
  id: string;
  titleEs: string; titleEn: string;
  descriptionEs: string; descriptionEn: string;
  suggestedPrice: number;
  category: Pillar;
  repeatable: boolean;
  icon?: string | null;
}

/**
 * What a kid can do now: every activity except the one-time ones they already
 * had approved. Grouped by pillar in the order the new-invoice screen shows
 * them, then cheapest first, instead of whatever order Firestore returns.
 */
export function offeredActivities<A extends OfferedActivity>(
  activities: A[], invoices: { status: string; activityId?: string | null }[],
): A[] {
  const used = new Set(invoices.filter((i) => i.status === 'approved').map((i) => i.activityId));
  const rank = (p: Pillar) => { const i = PILLARS.indexOf(p); return i < 0 ? PILLARS.length : i; };
  return activities
    .filter((a) => a.repeatable || !used.has(a.id))
    .sort((x, y) => rank(x.category) - rank(y.category) || x.suggestedPrice - y.suggestedPrice
      || (x.id < y.id ? -1 : 1));
}
