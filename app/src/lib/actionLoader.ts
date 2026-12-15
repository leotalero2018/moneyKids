import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * One app-wide count of actions in flight (a save, a callable, an upload).
 * <ActionLoader /> shows while it is above zero, so every action gets the
 * same loader no matter which screen started it.
 */
let pending = 0;
const listeners = new Set<() => void>();

function emit() { listeners.forEach((l) => l()); }

export function beginAction(): () => void {
  pending += 1;
  emit();
  let done = false;
  return () => {
    if (done) return; // ending twice must not hide another action's loader
    done = true;
    pending -= 1;
    emit();
  };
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
  );
}

/**
 * Drop-in for `useState(false)` on a screen's `busy` flag: while it is true the
 * app-wide loader shows too. Leaving the screen mid-action ends it.
 */
export function useBusy(): [boolean, (busy: boolean) => void] {
  const [busy, setBusyState] = useState(false);
  const end = useRef<(() => void) | null>(null);
  const setBusy = useCallback((next: boolean) => {
    if (next && !end.current) end.current = beginAction();
    if (!next && end.current) { end.current(); end.current = null; }
    setBusyState(next);
  }, []);
  useEffect(() => () => { end.current?.(); end.current = null; }, []);
  return [busy, setBusy];
}

/** Tests only. */
export function resetActions() { pending = 0; emit(); }
