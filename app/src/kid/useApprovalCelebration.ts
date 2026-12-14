import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DeductionLine } from '@money-kids/shared';

/** Newest ids are kept; the set can never grow without bound. */
const MAX_SEEN = 500;

export interface CelebrationInvoice {
  id: string;
  status: string;
  netAmount?: number;
  approvedAmount?: number;
  deductions?: DeductionLine[];
}

const keyFor = (familyId: string, kidId: string) => `mk.celebrated.${familyId}.${kidId}`;

/** string[] when stored, 'none' when no key yet, 'error' when storage throws. */
function read(key: string): string[] | 'none' | 'error' {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return 'none';
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return 'error'; }
}

function write(key: string, ids: string[]): void {
  try { localStorage.setItem(key, JSON.stringify(ids.slice(-MAX_SEEN))); } catch { /* not persisted */ }
}

/**
 * Marks invoices as already celebrated (e.g. the kid opened one directly).
 * Writes only when the device already has a seen set: with no key yet, home's
 * first run records every approved invoice silently anyway.
 */
export function markCelebrated(familyId: string, kidId: string, ids: string[]): void {
  const key = keyFor(familyId, kidId);
  const stored = read(key);
  if (stored === 'none' || stored === 'error') return;
  write(key, [...stored.filter((id) => !ids.includes(id)), ...ids]);
}

/** Whether this device already celebrated an invoice, so opening it again stays calm. */
export function wasCelebrated(familyId: string, kidId: string, id: string): boolean {
  const stored = read(keyFor(familyId, kidId));
  return Array.isArray(stored) && stored.includes(id);
}

/** Net and savings for a set of approved invoices; pre-deduction data counts approvedAmount, no savings. */
export function approvalTotals(invoices: CelebrationInvoice[]): { net: number; savings: number } {
  let net = 0;
  let savings = 0;
  for (const i of invoices) {
    net += i.netAmount ?? i.approvedAmount ?? 0;
    if (i.netAmount !== undefined) {
      for (const d of i.deductions ?? []) if (d.destination === 'savings') savings += d.amount;
    }
  }
  return { net, savings };
}

export function useApprovalCelebration(args: {
  familyId: string; kidId: string; invoices: CelebrationInvoice[]; loading: boolean;
  /** true while the snapshot comes from the local cache and may be empty or partial */
  fromCache?: boolean;
}): { pending: { net: number; savings: number } | null; dismiss(): void } {
  const { familyId, kidId, invoices, loading, fromCache = false } = args;
  const key = familyId && kidId ? keyFor(familyId, kidId) : null;
  const [seenState, setSeenState] = useState<{ key: string; ids: string[] } | null>(null);
  const seen = seenState && seenState.key === key ? seenState.ids : null;

  useEffect(() => {
    if (loading || !key || seen) return;
    const stored = read(key);
    if (stored === 'error') return;
    if (stored === 'none') {
      // first run on this device: old approvals are history, not news. Only a
      // server snapshot is the whole history; a cache one may be empty or partial.
      if (fromCache) return;
      const ids = invoices.filter((i) => i.status === 'approved').map((i) => i.id);
      write(key, ids);
      setSeenState({ key, ids });
    } else {
      setSeenState({ key, ids: stored });
    }
    // later approvals must stay "new": rerun only on these inputs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, key, fromCache, seen === null]);

  const fresh = useMemo(() => {
    if (loading || !seen) return [];
    return invoices.filter((i) => i.status === 'approved' && !seen.includes(i.id));
  }, [loading, seen, invoices]);

  const pending = useMemo(() => (fresh.length === 0 ? null : approvalTotals(fresh)), [fresh]);

  const dismiss = useCallback(() => {
    if (!key || fresh.length === 0) return;
    // keep only ids still approved in the query, then cap: a kid with more
    // than the cap never re-celebrates an old one
    const approved = new Set(invoices.filter((i) => i.status === 'approved').map((i) => i.id));
    const next = [...(seen ?? []), ...fresh.map((i) => i.id)].filter((id) => approved.has(id));
    const capped = next.slice(-MAX_SEEN);
    write(key, capped);
    setSeenState({ key, ids: capped });
  }, [key, fresh, seen, invoices]);

  return { pending, dismiss };
}
