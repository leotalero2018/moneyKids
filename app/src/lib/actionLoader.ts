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
const timers = new Set<ReturnType<typeof setTimeout>>();

/**
 * Only the app-wide loader times out. A tapped Button and a screen's own
 * `busy` flag (useBusy) stay on until the work settles, so no money button
 * re-enables while its callable is in flight. The release is NOT what stops a
 * double submit across screens: the server does — approveInvoice checks the
 * invoice status inside its transaction, and recordPayout is idempotent per
 * requestId.
 */
export function beginAction(): () => void {
  pending += 1;
  emit();
  const gen = generation;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    // ending twice, or after a reset, must not hide another action's loader
    if (done || gen !== generation) return;
    done = true;
    if (timer !== undefined) { clearTimeout(timer); timers.delete(timer); }
    pending -= 1;
    emit();
  };
  timer = setTimeout(end, MAX_ACTION_MS);
  timers.add(timer);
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
  const busyRef = useRef(false);
  const setBusy = useCallback((next: boolean) => {
    // an await that lands after unmount would start an action nothing ends
    if (!mounted.current) return;
    busyRef.current = next;
    if (next && !end.current) end.current = beginAction();
    if (!next && end.current) { end.current(); end.current = null; }
    setBusyState(next);
  }, []);
  useEffect(() => {
    mounted.current = true;
    // StrictMode unmounts and remounts once in dev: a busy flag that survived
    // the remount takes its loader back
    if (busyRef.current && !end.current) end.current = beginAction();
    return () => { mounted.current = false; end.current?.(); end.current = null; };
  }, []);
  return [busy, setBusy];
}

/** @internal Tests only: forgets every action in flight. Never call from a screen. */
export function resetActions() {
  generation += 1;
  timers.forEach(clearTimeout);
  timers.clear();
  pending = 0;
  emit();
}
