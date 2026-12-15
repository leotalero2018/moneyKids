import { useCallback, useEffect, useMemo, useState } from 'react';
import { milestonesBetween } from './trail.js';

/** One hop from a stop to the next. */
export const HOP_MS = 600;
/** After a long absence only the last hops play; the rest is skipped. */
export const MAX_HOPS = 5;

export interface Party {
  /** 'first': what they had already earned when the map opened for the first time */
  kind: 'first' | 'unlock';
  /** milestones to reveal, oldest first; a first party may have none */
  milestones: number[];
}

const keyFor = (familyId: string, kidId: string) => `mk.map.${familyId}.${kidId}`;

/** Steps this phone last showed; null when never opened, 'unknown' when storage is no help. */
function read(key: string): number | null | 'unknown' {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const shown = (JSON.parse(raw) as { shown?: unknown } | null)?.shown;
    return typeof shown === 'number' && Number.isInteger(shown) && shown >= 0 ? shown : 'unknown';
  } catch { return 'unknown'; }
}

function write(key: string, shown: number): void {
  try { localStorage.setItem(key, JSON.stringify({ shown })); } catch { /* not persisted */ }
}

interface State {
  key: string;
  /** steps already celebrated on this phone; null until the first party ends */
  shown: number | null;
  /** where the avatar last stood */
  pos: number;
}

function load(key: string, steps: number): State {
  const shown = read(key);
  // with no memory to trust, today's place is the baseline: no party, no replay
  return { key, shown: shown === 'unknown' ? steps : shown, pos: 0 };
}

/**
 * Decides what the map plays: hops from the steps this phone last showed to
 * the steps the kid has now, then the party for any milestone reached. A party
 * is only marked as seen when dismissed, so closing the app never loses one.
 */
export function useMapJourney({ familyId, kidId, steps, reducedMotion }: {
  familyId: string; kidId: string; steps: number; reducedMotion: boolean;
}): { at: number; hopping: boolean; party: Party | null; dismiss(): void } {
  const key = keyFor(familyId, kidId);
  const [held, setState] = useState(() => load(key, steps));
  let state = held;
  if (held.key !== key) {
    // a different kid: never play, even for one render, from the last one's place
    state = load(key, steps);
    setState(state);
  }
  const { shown, pos } = state;

  const start = reducedMotion || shown === null || steps <= shown
    ? steps
    : Math.max(shown, steps - MAX_HOPS);
  const at = Math.min(Math.max(pos, start), steps);
  const hopping = at < steps;

  useEffect(() => {
    if (!hopping) return;
    const timer = setTimeout(() => setState((s) => (s.key === key ? { ...s, pos: at + 1 } : s)), HOP_MS);
    return () => clearTimeout(timer);
  }, [key, at, hopping]);

  const party = useMemo((): Party | null => {
    if (hopping) return null;
    if (shown === null) return steps > 0 ? { kind: 'first', milestones: milestonesBetween(0, steps) } : null;
    const milestones = milestonesBetween(shown, steps);
    return milestones.length > 0 ? { kind: 'unlock', milestones } : null;
  }, [hopping, shown, steps]);

  const settle = useCallback(() => {
    write(key, steps);
    setState((s) => (s.key === key ? { ...s, shown: steps, pos: steps } : s));
  }, [key, steps]);

  // nothing to celebrate: arriving is enough. Fewer steps than shown is only a
  // stale cache, and must not overwrite the higher number
  const arrived = !hopping && party === null && (shown === null || steps > shown);
  useEffect(() => { if (arrived) settle(); }, [arrived, settle]);

  return { at, hopping, party, dismiss: settle };
}
