import type { Pillar } from './catalog.js';
import { PILLARS } from './catalog.js';

/**
 * The parent's weekly report, computed from what the app already stores:
 * approved invoices and the ledger. Pure functions, so the week math is
 * tested without Firestore.
 */
export interface ProgressInvoice {
  id: string;
  activityId: string | null;
  category?: Pillar | null;
  description: string;
  approvedAmount?: number;
  deductions?: { nameEs: string; nameEn: string; amount: number; destination: string }[];
  createdAt: Date;
  approvedAt?: Date | null;
  approvalNote?: string | null;
  counterOffer?: { amount: number; note?: string } | null;
}

export interface LedgerRow {
  id: string;
  type: 'credit' | 'savings-credit' | 'payout' | 'punishment' | 'punishment-undo' | string;
  balance: 'spendable' | 'savings' | string;
  amount: number;
  at: Date;
  invoiceId?: string;
  note?: string;
  /** why, on a punishment */
  reason?: string;
  /** on a punishment-undo: the id of the punishment it returned */
  undoes?: string;
  createdBy?: string;
}

/** Movements that lower a balance; every other type raises it. Amounts are always positive. */
export function isMoneyOut(type: string): boolean {
  return type === 'payout' || type === 'punishment';
}

/** Monday 00:00 of the date's week, in the device's time zone. */
export function weekStart(date: Date): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const sinceMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - sinceMonday);
  return start;
}

/** The same weekday n weeks later (n may be negative); setDate keeps local midnight across DST. */
export function addWeeks(week: Date, n: number): Date {
  const next = new Date(week);
  next.setDate(next.getDate() + 7 * n);
  return next;
}

/** When an invoice was approved: its own stamp, else its ledger entry, else when it was made. */
export function approvalTime(inv: ProgressInvoice, ledgerAt: Map<string, Date>): Date {
  return inv.approvedAt ?? ledgerAt.get(inv.id) ?? inv.createdAt;
}

const emptyPillars = (): Record<Pillar, number> =>
  Object.fromEntries(PILLARS.map((p) => [p, 0])) as Record<Pillar, number>;

const inWeek = (t: Date, week: Date) => t >= week && t < addWeeks(week, 1);

export function weekSummary(invoices: ProgressInvoice[], ledgerAt: Map<string, Date>, week: Date): {
  count: number; earned: number; saved: number; byPillar: Record<Pillar, number>; items: ProgressInvoice[];
} {
  const items = invoices.filter((i) => inWeek(approvalTime(i, ledgerAt), week));
  const byPillar = emptyPillars();
  let earned = 0;
  let saved = 0;
  for (const i of items) {
    if (i.category) byPillar[i.category] += 1;
    earned += i.approvedAmount ?? 0;
    saved += (i.deductions ?? []).filter((l) => l.destination === 'savings').reduce((s, l) => s + l.amount, 0);
  }
  return { count: items.length, earned, saved, byPillar, items };
}

/** Tasks approved per week, n weeks ending at `lastWeek`, oldest first. */
export function weeklyCounts(
  invoices: ProgressInvoice[], ledgerAt: Map<string, Date>, lastWeek: Date, n = 8,
): { week: Date; count: number }[] {
  return Array.from({ length: n }, (_, k) => {
    const week = addWeeks(lastWeek, k - (n - 1));
    return { week, count: invoices.filter((i) => inWeek(approvalTime(i, ledgerAt), week)).length };
  });
}

/**
 * Newest-first ledger rows with the balance of the pile each one touched,
 * right after it. Walks back from today's balances: amounts are positive,
 * credits added, payouts and punishments took away.
 */
export function withRunningBalance(
  entries: LedgerRow[], spendable: number, savings: number,
): (LedgerRow & { after: number })[] {
  const now = { spendable, savings } as Record<string, number>;
  return entries.map((e) => {
    const pile = e.balance === 'savings' ? 'savings' : 'spendable';
    const after = now[pile]!;
    now[pile] = after - (isMoneyOut(e.type) ? -e.amount : e.amount);
    return { ...e, after };
  });
}

/** Why it was good: the approval comment, else the note sent with a counter-offer. */
export function reasonFor(inv: ProgressInvoice): string | null {
  return inv.approvalNote || inv.counterOffer?.note || null;
}
