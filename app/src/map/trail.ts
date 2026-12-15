import { STEPS_PER_MILESTONE } from '../lib/avatars.js';
import { PILLARS, type Pillar } from '../lib/catalog.js';

/** The parts of a Firestore Timestamp the trail needs. */
interface When { toMillis(): number }

export interface TrailInvoice {
  id: string;
  status: string;
  category?: Pillar | null;
  approvedAt?: When | null;
  createdAt?: When | null;
}

export interface Stop {
  /** 1 is the first stop, at the bottom of the trail */
  n: number;
  kind: 'done' | 'waiting' | 'next';
  milestone: boolean;
  /** what the activity behind a done stop was about; null when not known */
  pillar: Pillar | null;
}

/** Size of the trail's drawing, in SVG units. */
export const TRAIL_WIDTH = 320;
const STOP_GAP = 88;
/** Extra room the trail opens in front of the avatar for the paths to choose. */
export const FORK_HEIGHT = 280;
/** From the avatar's stop to the next one, across the fork. */
export const FORK_SPAN = STOP_GAP + FORK_HEIGHT;

/** How many more steps to the next milestone: 1 to STEPS_PER_MILESTONE. */
export function stepsToMilestone(steps: number): number {
  return STEPS_PER_MILESTONE - (steps % STEPS_PER_MILESTONE);
}

/** The milestones (1, 2, …) reached going from `from` steps to `to`. */
export function milestonesBetween(from: number, to: number): number[] {
  const first = Math.floor(from / STEPS_PER_MILESTONE) + 1;
  const last = Math.floor(to / STEPS_PER_MILESTONE);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
}

/**
 * `steps` is the server's count and decides how many stops are done. The
 * invoices only add colour: the phone's copy can be behind, so a done stop
 * with no known invoice simply has no pillar.
 */
export function buildTrail(steps: number, invoices: TrailInvoice[]): Stop[] {
  const when = (i: TrailInvoice) => (i.approvedAt ?? i.createdAt)?.toMillis() ?? 0;
  const approved = invoices.filter((i) => i.status === 'approved').sort((a, b) => when(a) - when(b));
  const waiting = invoices.some((i) => i.status === 'sent');
  const total = steps + stepsToMilestone(steps) + STEPS_PER_MILESTONE;
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const category = n <= steps ? approved[i]?.category : null;
    return {
      n,
      kind: n <= steps ? 'done' : n === steps + 1 && waiting ? 'waiting' : 'next',
      milestone: n % STEPS_PER_MILESTONE === 0,
      pillar: category && PILLARS.includes(category) ? category : null,
    };
  });
}

/**
 * Centre of stop `n` on a trail of `total` stops: winding, and going up. The
 * fork opens above stop `forkAfter`, pushing it and every earlier stop down.
 */
export function stopPosition(n: number, total: number, forkAfter = 0): { x: number; y: number } {
  return {
    x: TRAIL_WIDTH / 2 + 100 * Math.sin((n * Math.PI) / 3),
    y: (total - n) * STOP_GAP + STOP_GAP / 2 + (n <= forkAfter ? FORK_HEIGHT : 0),
  };
}

/** Height of the drawing for a trail of `total` stops. */
export function trailHeight(total: number, forkAfter = 0): number {
  return total * STOP_GAP + (forkAfter > 0 ? FORK_HEIGHT : 0);
}
