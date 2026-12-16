import type { Pillar } from '../lib/catalog.js';
import { offeredActivities, type OfferedActivity } from '../lib/offered.js';

/** How many ways the trail splits. */
export const MAX_PATHS = 3;

export interface PathInvoice {
  id: string;
  status: string;
  activityId?: string | null;
  category?: Pillar | null;
  description: string;
  /** null for a moment after this phone creates one */
  createdAt?: { toMillis(): number } | null;
}

export type Path =
  | { kind: 'activity'; activity: OfferedActivity }
  /** waiting on the kid: a draft, sent back, or offered another price */
  | { kind: 'unfinished'; invoice: PathInvoice; activity: OfferedActivity | null; pillar: Pillar | null };

const UNFINISHED = ['draft', 'returned', 'countered'];
const madeAt = (i: PathInvoice) => i.createdAt?.toMillis() ?? Infinity;

/**
 * The activities to put in front of the kid: what they left unfinished (the
 * newest only, so an old draft never hides new ideas), always one from
 * Aprender if there is any, then the ones they have gone longest without
 * doing, from different pillars where possible. Depends only on its input, so
 * the paths stay put until the kid does something.
 */
export function choosePaths(activities: OfferedActivity[], invoices: PathInvoice[]): Path[] {
  const unfinished = invoices.filter((i) => UNFINISHED.includes(i.status))
    .sort((a, b) => (madeAt(a) === madeAt(b) ? (a.id < b.id ? -1 : 1) : madeAt(b) > madeAt(a) ? 1 : -1))[0];
  const paths: Path[] = [];
  const pillars = new Set<Pillar | null>();
  if (unfinished) {
    const activity = activities.find((a) => a.id === unfinished.activityId) ?? null;
    const pillar = activity?.category ?? unfinished.category ?? null;
    paths.push({ kind: 'unfinished', invoice: unfinished, activity, pillar });
    pillars.add(pillar);
  }

  const last = new Map<string, number>();
  for (const i of invoices) {
    if (i.activityId) last.set(i.activityId, Math.max(last.get(i.activityId) ?? -Infinity, madeAt(i)));
  }
  const lastDone = (a: OfferedActivity) => last.get(a.id) ?? -Infinity;
  const left = offeredActivities(activities, invoices)
    .filter((a) => a.id !== unfinished?.activityId)
    // compared, not subtracted: Infinity - Infinity is NaN
    .sort((a, b) => (lastDone(a) === lastDone(b) ? 0 : lastDone(a) < lastDone(b) ? -1 : 1));

  const take = (wanted: (a: OfferedActivity) => boolean): boolean => {
    const i = left.findIndex(wanted);
    if (i < 0 || paths.length >= MAX_PATHS) return false;
    const [activity] = left.splice(i, 1);
    paths.push({ kind: 'activity', activity: activity! });
    pillars.add(activity!.category);
    return true;
  };
  if (!pillars.has('learn')) take((a) => a.category === 'learn');
  while (take((a) => !pillars.has(a.category)) || take(() => true)) { /* until full or out of activities */ }
  return paths;
}
