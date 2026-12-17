import { describe, it, expect } from 'vitest';
import {
  approvalTime, reasonFor, weekStart, weekSummary, weeklyCounts, withRunningBalance,
  type LedgerRow, type ProgressInvoice,
} from './progress.js';

const d = (s: string) => new Date(s);
const inv = (id: string, extra: Partial<ProgressInvoice> = {}): ProgressInvoice => ({
  id, activityId: null, category: 'learn', description: id, approvedAmount: 5000, deductions: [],
  createdAt: d('2026-12-01T10:00:00'), approvedAt: d('2026-12-15T10:00:00'), ...extra,
});

describe('weekStart', () => {
  it('is Monday 00:00 of the same week', () => {
    expect(weekStart(d('2026-12-16T15:00:00'))).toEqual(d('2026-12-14T00:00:00'));
    expect(weekStart(d('2026-12-14T00:00:00'))).toEqual(d('2026-12-14T00:00:00'));
  });
  it('sunday belongs to previous week', () => {
    expect(weekStart(d('2026-12-20T23:30:00'))).toEqual(d('2026-12-14T00:00:00'));
  });
});

describe('approvalTime', () => {
  it('approval time fallback: approvedAt, else the ledger entry, else createdAt', () => {
    const ledger = new Map([['b', d('2026-12-10T09:00:00')]]);
    expect(approvalTime(inv('a'), ledger)).toEqual(d('2026-12-15T10:00:00'));
    expect(approvalTime(inv('b', { approvedAt: null }), ledger)).toEqual(d('2026-12-10T09:00:00'));
    expect(approvalTime(inv('c', { approvedAt: null }), ledger)).toEqual(d('2026-12-01T10:00:00'));
  });
});

describe('weekSummary', () => {
  it('counts the week\'s approvals, what they earned and saved, by pillar', () => {
    const invoices = [
      inv('a', { category: 'learn', deductions: [{ nameEs: 'Ahorro', nameEn: 'Savings', amount: 1000, destination: 'savings' }, { nameEs: 'Impuesto', nameEn: 'Tax', amount: 500, destination: 'withheld' }] }),
      inv('b', { category: 'courage', approvedAmount: 3000, approvedAt: d('2026-12-20T20:00:00') }),
      inv('old', { approvedAt: d('2026-12-08T10:00:00') }),
    ];
    const s = weekSummary(invoices, new Map(), d('2026-12-14T00:00:00'));
    expect(s.count).toBe(2);
    expect(s.earned).toBe(8000);
    expect(s.saved).toBe(1000);
    expect(s.byPillar).toEqual({ learn: 1, courage: 1, ideas: 0, help: 0 });
    expect(s.items.map((i) => i.id).sort()).toEqual(['a', 'b']);
  });
  it('is all zeros for a kid with no approvals', () => {
    const s = weekSummary([], new Map(), d('2026-12-14T00:00:00'));
    expect(s).toEqual({ count: 0, earned: 0, saved: 0, byPillar: { learn: 0, courage: 0, ideas: 0, help: 0 }, items: [] });
  });
});

describe('weeklyCounts', () => {
  it('gives 8 weeks oldest first, zeros included', () => {
    const counts = weeklyCounts(
      [inv('a'), inv('b', { approvedAt: d('2026-12-02T10:00:00') })], new Map(), d('2026-12-14T00:00:00'),
    );
    expect(counts).toHaveLength(8);
    expect(counts[7]).toEqual({ week: d('2026-12-14T00:00:00'), count: 1 });
    expect(counts[6]).toEqual({ week: d('2026-12-07T00:00:00'), count: 0 });
    expect(counts[5]).toEqual({ week: d('2026-11-30T00:00:00'), count: 1 });
    expect(counts[0]!.week).toEqual(d('2026-10-26T00:00:00'));
  });
});

describe('withRunningBalance', () => {
  it('walks back from today\'s balances; a payout lowers only its own pile', () => {
    const rows: LedgerRow[] = [
      { id: 'p', type: 'payout', balance: 'spendable', amount: 2000, at: d('2026-12-16') },
      { id: 's', type: 'savings-credit', balance: 'savings', amount: 1000, at: d('2026-12-15') },
      { id: 'c', type: 'credit', balance: 'spendable', amount: 4000, at: d('2026-12-15') },
    ];
    expect(withRunningBalance(rows, 2000, 1000).map((r) => [r.id, r.after])).toEqual([
      ['p', 2000], ['s', 1000], ['c', 4000],
    ]);
  });

  it('a punishment is money out and its return is money in', () => {
    const rows: LedgerRow[] = [
      { id: 'u', type: 'punishment-undo', balance: 'spendable', amount: 2000, at: d('2026-12-16') },
      { id: 'x', type: 'punishment', balance: 'spendable', amount: 2000, at: d('2026-12-15') },
      { id: 'c', type: 'credit', balance: 'spendable', amount: 4000, at: d('2026-12-14') },
    ];
    expect(withRunningBalance(rows, 4000, 0).map((r) => r.after)).toEqual([4000, 2000, 4000]);
  });
});

describe('reasonFor', () => {
  it('prefers the approval comment, then the counter-offer note', () => {
    expect(reasonFor(inv('a', { approvalNote: 'Bien', counterOffer: { amount: 1, note: 'Faltó' } }))).toBe('Bien');
    expect(reasonFor(inv('a', { counterOffer: { amount: 1, note: 'Faltó' } }))).toBe('Faltó');
    expect(reasonFor(inv('a'))).toBeNull();
  });
});
