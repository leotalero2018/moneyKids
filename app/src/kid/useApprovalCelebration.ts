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

export function useApprovalCelebration(args: {
  familyId: string; kidId: string; invoices: CelebrationInvoice[]; loading: boolean;
}): { pending: { net: number; savings: number } | null; dismiss(): void } {
  const { familyId, kidId, invoices, loading } = args;
  const key = familyId && kidId ? keyFor(familyId, kidId) : null;
  const [seen, setSeen] = useState<string[] | null>(null);

  useEffect(() => {
    setSeen(null);
    if (loading || !key) return;
    const stored = read(key);
    if (stored === 'error') return;
    if (stored === 'none') {
      // first run on this device: old approvals are history, not news
      const ids = invoices.filter((i) => i.status === 'approved').map((i) => i.id);
      write(key, ids);
      setSeen(ids);
    } else {
      setSeen(stored);
    }
    // only when loading finishes or the kid changes; later approvals must stay "new"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, key]);

  const fresh = useMemo(() => {
    if (loading || !seen) return [];
    return invoices.filter((i) => i.status === 'approved' && !seen.includes(i.id));
  }, [loading, seen, invoices]);

  const pending = useMemo(() => {
    if (fresh.length === 0) return null;
    let net = 0;
    let savings = 0;
    for (const i of fresh) {
      net += i.netAmount ?? i.approvedAmount ?? 0;
      if (i.netAmount !== undefined) {
        for (const d of i.deductions ?? []) if (d.destination === 'savings') savings += d.amount;
      }
    }
    return { net, savings };
  }, [fresh]);

  const dismiss = useCallback(() => {
    if (!key || fresh.length === 0) return;
    const next = [...(seen ?? []), ...fresh.map((i) => i.id)];
    write(key, next);
    setSeen(next);
  }, [key, fresh, seen]);

  return { pending, dismiss };
}
