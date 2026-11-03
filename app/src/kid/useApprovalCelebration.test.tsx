import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useApprovalCelebration, markCelebrated, approvalTotals, type CelebrationInvoice } from './useApprovalCelebration.js';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
  };
}
const KEY = 'mk.celebrated.f1.k1';
const inv = (id: string, extra: Partial<CelebrationInvoice> = {}): CelebrationInvoice => (
  { id, status: 'approved', netAmount: 1000, approvedAmount: 1000, deductions: [], ...extra }
);
const third = inv('c', {
  netAmount: 7000, approvedAmount: 9000,
  deductions: [
    { nameEs: 'Ahorro', nameEn: 'Savings', basisPoints: 2000, amount: 2000, destination: 'savings' },
  ] as never,
});

beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()); });
afterEach(() => { vi.unstubAllGlobals(); });

function mount(invoices: CelebrationInvoice[], loading = false) {
  return renderHook(
    (p: { invoices: CelebrationInvoice[]; loading: boolean }) =>
      useApprovalCelebration({ familyId: 'f1', kidId: 'k1', ...p }),
    { initialProps: { invoices, loading } },
  );
}

describe('useApprovalCelebration', () => {
  it('first run records the approved ids silently', () => {
    const { result } = mount([inv('a'), inv('b'), inv('x', { status: 'sent' })]);
    expect(result.current.pending).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'b']);
  });

  it('does nothing while loading', () => {
    const { result } = mount([inv('a')], true);
    expect(result.current.pending).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a new approval is pending until dismissed, and stays dismissed on remount', () => {
    localStorage.setItem(KEY, JSON.stringify(['a', 'b']));
    const { result, unmount } = mount([inv('a'), inv('b'), third]);
    expect(result.current.pending).toEqual({ net: 7000, savings: 2000 });
    act(() => result.current.dismiss());
    expect(result.current.pending).toBeNull();
    unmount();
    expect(mount([inv('a'), inv('b'), third]).result.current.pending).toBeNull();
  });

  it('first run then a later approval celebrates', () => {
    const { result, rerender } = mount([inv('a')]);
    rerender({ invoices: [inv('a'), third], loading: false });
    expect(result.current.pending).toEqual({ net: 7000, savings: 2000 });
  });

  it('combines two new approvals', () => {
    localStorage.setItem(KEY, JSON.stringify(['a']));
    const { result } = mount([inv('a'), third, inv('d', { netAmount: 500, approvedAmount: 500 })]);
    expect(result.current.pending).toEqual({ net: 7500, savings: 2000 });
  });

  it('pre-deduction invoices count approvedAmount with no savings', () => {
    localStorage.setItem(KEY, JSON.stringify([]));
    const { result } = mount([{ id: 'o', status: 'approved', approvedAmount: 4000 }]);
    expect(result.current.pending).toEqual({ net: 4000, savings: 0 });
  });

  it('withheld deductions are not savings', () => {
    localStorage.setItem(KEY, JSON.stringify([]));
    const w = inv('w', {
      netAmount: 800, deductions: [
        { nameEs: 'x', nameEn: 'x', basisPoints: 1000, amount: 100, destination: 'withheld' },
      ] as never,
    });
    expect(mount([w]).result.current.pending).toEqual({ net: 800, savings: 0 });
  });

  it('caps the stored ids at the newest 500', () => {
    const old = Array.from({ length: 500 }, (_, i) => `o${i}`);
    localStorage.setItem(KEY, JSON.stringify(old));
    const { result } = mount([...old.map((id) => inv(id)), third]);
    act(() => result.current.dismiss());
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored).toHaveLength(500);
    expect(stored[499]).toBe('c');
    expect(stored[0]).toBe('o1');
  });

  it('a first cache snapshot never becomes the baseline; the server one does', () => {
    const { result, rerender } = renderHook(
      (p: { invoices: CelebrationInvoice[]; fromCache: boolean }) =>
        useApprovalCelebration({ familyId: 'f1', kidId: 'k1', loading: false, ...p }),
      { initialProps: { invoices: [] as CelebrationInvoice[], fromCache: true } },
    );
    expect(result.current.pending).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
    rerender({ invoices: [inv('a'), inv('b')], fromCache: false });
    expect(result.current.pending).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'b']);
  });

  it('a partial cache snapshot on first run celebrates nothing', () => {
    const { result } = renderHook(() => useApprovalCelebration({
      familyId: 'f1', kidId: 'k1', loading: false, fromCache: true, invoices: [inv('a')],
    }));
    expect(result.current.pending).toBeNull();
  });

  it('after the baseline, cache snapshots celebrate normally', () => {
    localStorage.setItem(KEY, JSON.stringify(['a']));
    const { result } = renderHook(() => useApprovalCelebration({
      familyId: 'f1', kidId: 'k1', loading: false, fromCache: true, invoices: [inv('a'), third],
    }));
    expect(result.current.pending).toEqual({ net: 7000, savings: 2000 });
  });

  it('a throwing localStorage means nothing pending and never throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); },
    });
    const { result } = mount([inv('a')]);
    expect(result.current.pending).toBeNull();
    expect(() => act(() => result.current.dismiss())).not.toThrow();
    expect(() => markCelebrated('f1', 'k1', ['a'])).not.toThrow();
  });

  it('markCelebrated adds to an existing set only', () => {
    markCelebrated('f1', 'k1', ['z']);
    expect(localStorage.getItem(KEY)).toBeNull();
    localStorage.setItem(KEY, JSON.stringify(['a']));
    markCelebrated('f1', 'k1', ['z']);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['a', 'z']);
  });
});

describe('approvalTotals', () => {
  it('sums net and savings', () => {
    expect(approvalTotals([third, inv('d')])).toEqual({ net: 8000, savings: 2000 });
  });
});
