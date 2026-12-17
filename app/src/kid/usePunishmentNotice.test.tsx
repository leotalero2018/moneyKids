import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { doc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { kidBundle, parentFb } from '../firebase.js';
import { callables } from '../lib/callables.js';
import { clearFirestoreData, seedDoc, signInTestKid, signInTestParent } from '../test/emulator.js';
import { FirebaseProvider } from '../firebase/FirebaseContext.js';
import { usePunishmentNotice } from './usePunishmentNotice.js';

const familyId = 'famNotice';
const KEY = `mk.punishments.${familyId}.k1`;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

const took = (id: string, at: Date, kidId = 'k1') => seedDoc(`families/${familyId}/ledger/${id}`, {
  kidId, type: 'punishment', balance: 'spendable', amount: 2000, reason: 'hit', note: '', createdBy: 'p1', at,
});

// this test environment has no localStorage of its own
function storage(broken = false) {
  const data = new Map<string, string>();
  const guard = () => { if (broken) throw new Error('denied'); };
  return {
    getItem: (k: string) => { guard(); return data.get(k) ?? null; },
    setItem: (k: string, v: string) => { guard(); data.set(k, v); },
  };
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', storage());
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  await signInTestParent('noticeparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 7000, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
});
afterEach(() => { vi.unstubAllGlobals(); });

const run = () => renderHook(() => usePunishmentNotice(familyId, 'k1'), {
  wrapper: ({ children }) => <FirebaseProvider value={kidBundle()}>{children}</FirebaseProvider>,
});

describe('usePunishmentNotice', () => {
  it('first run on a device: a recent one shows, one from last week is history', async () => {
    await took('old', daysAgo(8));
    await took('fresh', daysAgo(1));
    await took('sibling', daysAgo(1), 'k2');
    const { result } = run();
    await waitFor(() => expect(result.current.notice?.id).toBe('fresh'));
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['old']);
  });

  it('once the device keeps a record, an old unseen one still shows', async () => {
    localStorage.setItem(KEY, '[]');
    await took('old', daysAgo(20));
    const { result } = run();
    await waitFor(() => expect(result.current.notice?.id).toBe('old'));
  });

  it('closed stays closed, also after coming back; then the next one shows', async () => {
    await took('a', daysAgo(3));
    await took('b', daysAgo(2));
    const first = run();
    await waitFor(() => expect(first.result.current.notice?.id).toBe('a'));
    act(() => first.result.current.dismiss());
    expect(first.result.current.notice?.id).toBe('b');
    first.unmount();
    const again = run();
    await waitFor(() => expect(again.result.current.notice?.id).toBe('b'));
    act(() => again.result.current.dismiss());
    expect(again.result.current.notice).toBeNull();
  });

  it('returned after it was on screen but not closed: says so, also after reopening the app', async () => {
    await took('a', daysAgo(1));
    const first = run();
    await waitFor(() => expect(first.result.current.notice?.id).toBe('a'));
    act(() => first.result.current.markShown());
    first.unmount();
    await seedDoc(`families/${familyId}/ledger/undo_a`, {
      kidId: 'k1', type: 'punishment-undo', balance: 'spendable', amount: 2000, undoes: 'a', createdBy: 'p1', at: new Date(),
    });
    const again = run();
    await waitFor(() => expect(again.result.current.notice?.id).toBe('undo_a'));
    act(() => again.result.current.dismiss());
    expect(again.result.current.notice).toBeNull();
  });

  it('one that arrives while the app is open shows', async () => {
    const { result } = run();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.notice).toBeNull();
    await took('live', new Date());
    await waitFor(() => expect(result.current.notice?.id).toBe('live'));
  });

  it('a phone that stores nothing still shows it, and still closes it', async () => {
    vi.stubGlobal('localStorage', storage(true));
    await took('a', daysAgo(1));
    const { result } = run();
    await waitFor(() => expect(result.current.notice?.id).toBe('a'));
    act(() => result.current.dismiss());
    expect(result.current.notice).toBeNull();
  });
});
