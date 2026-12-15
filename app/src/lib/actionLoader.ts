import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * One app-wide count of actions in flight (a save, a callable, an upload).
 * <ActionLoader /> shows while it is above zero, so every action gets the
 * same loader no matter which screen started it.
 */
let pending = 0;
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

/**
 * The loader lets go after this long even if the action has not settled: an
 * offline Firestore write resolves only on server ack, which may be minutes
 * away, and the local write has already repainted the screen by then.
 */
export const MAX_ACTION_MS = 15_000;

let generation = 0;

export function beginAction(): () => void {
  pending += 1;
  emit();
  const gen = generation;
  let done = false;
  const end = () => {
    // ending twice, or after a reset, must not hide another action's loader
    if (done || gen !== generation) return;
    done = true;
    clearTimeout(timer);
    pending = Math.max(0, pending - 1);
    emit();
  };
  const timer = setTimeout(end, MAX_ACTION_MS);
  return end;
}

/** Shows the loader until `work` settles; passes its result or error through. */
export function trackAction<T>(work: Promise<T>): Promise<T> {
  const end = beginAction();
  return work.finally(end);
}

export function useActionPending(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => pending > 0,
    () => false,
  );
}

/**
 * Drop-in for `useState(false)` on a screen's `busy` flag: while it is true the
 * app-wide loader shows too. Leaving the screen mid-action ends it.
 */
export function useBusy(): [boolean, (busy: boolean) => void] {
  const [busy, setBusyState] = useState(false);
  const end = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const setBusy = useCallback((next: boolean) => {
    // an await that lands after unmount would start an action nothing ends
    if (next && !end.current && mounted.current) end.current = beginAction();
    if (!next && end.current) { end.current(); end.current = null; }
    setBusyState(next);
  }, []);
  useEffect(() => {
    mounted.current = true; // StrictMode unmounts and remounts once in dev
    return () => { mounted.current = false; end.current?.(); end.current = null; };
  }, []);
  return [busy, setBusy];
}

/** Tests only: forgets every action in flight. */
export function resetActions() { generation += 1; pending = 0; emit(); }
