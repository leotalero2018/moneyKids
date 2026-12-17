import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { punishKidCore, undoPunishmentCore } from './punishment.js';

let db: Firestore;
const parent = { uid: 'p1', token: {} } as never;
const otherParent = { uid: 'p2', token: {} } as never;
const foreignParent = { uid: 'p9', token: {} } as never;
const kidAuth = { uid: 'kid_fam1_k1', token: { role: 'kid', familyId: 'fam1', kidId: 'k1' } } as never;

const base = {
  familyId: 'fam1', kidId: 'k1', amount: 3000, reason: 'hit' as const, note: 'Pídele perdón', requestId: 'req-0001',
};
const undo = { familyId: 'fam1', punishmentId: 'punishment_req-0001' };

const kid = async () => (await db.doc('families/fam1/kids/k1').get()).data()!;
const ledger = async () => (await db.collection('families/fam1/ledger').get()).docs;
async function untouched() {
  expect(await kid()).toMatchObject({ spendableBalance: 7000, savingsBalance: 2000 });
  expect(await ledger()).toHaveLength(0);
}

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

beforeEach(async () => {
  await db.recursiveDelete(db.doc('families/fam1'));
  await db.recursiveDelete(db.doc('families/fam2'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [] });
  await db.doc('families/fam1/members/p1').set({ role: 'parent', displayName: 'Leo' });
  await db.doc('families/fam1/members/p2').set({ role: 'parent', displayName: 'Ana' });
  await db.doc('families/fam1/kids/k1').set({
    name: 'Mia', birthYear: 2016, deductionsEnabled: true, spendableBalance: 7000, savingsBalance: 2000, mapSteps: 3,
  });
  await db.doc('families/fam2').set({ name: 'O', language: 'es', currency: 'COP', createdBy: 'p9', deductionRules: [] });
  await db.doc('families/fam2/members/p9').set({ role: 'parent', displayName: 'Otro' });
});

describe('punishKidCore', () => {
  it('takes the money and records why', async () => {
    await punishKidCore(db, parent, base);
    expect(await kid()).toMatchObject({ spendableBalance: 4000, savingsBalance: 2000, mapSteps: 3 });
    const entry = (await db.doc('families/fam1/ledger/punishment_req-0001').get()).data()!;
    expect(entry.at).toBeDefined();
    delete entry.at;
    expect(entry).toEqual({
      kidId: 'k1', type: 'punishment', balance: 'spendable', amount: 3000,
      reason: 'hit', note: 'Pídele perdón', createdBy: 'p1',
    });
  });

  it('the same request twice takes it once, and a different one is refused', async () => {
    expect(await punishKidCore(db, parent, base)).toEqual({ taken: true });
    expect(await punishKidCore(db, parent, base)).toEqual({ taken: false });
    expect((await kid()).spendableBalance).toBe(4000);
    for (const other of [{ amount: 100 }, { reason: 'lie' as const }, { note: 'x' }]) {
      await expect(punishKidCore(db, parent, { ...base, ...other })).rejects.toThrow(/mismatch/i);
    }
    await expect(punishKidCore(db, otherParent, base)).rejects.toThrow(/mismatch/i);
    expect((await kid()).spendableBalance).toBe(4000);
    expect(await ledger()).toHaveLength(1);
  });

  it('takes it once when the same request arrives twice at the same moment', async () => {
    await Promise.all([punishKidCore(db, parent, base), punishKidCore(db, parent, base)]);
    expect((await kid()).spendableBalance).toBe(4000);
    expect(await ledger()).toHaveLength(1);
  });

  it('refuses amounts that are not a whole part of the balance', async () => {
    for (const amount of [0, -5, 1.5, NaN, '100' as never]) {
      await expect(punishKidCore(db, parent, { ...base, amount })).rejects.toThrow(/amount/i);
    }
    await expect(punishKidCore(db, parent, { ...base, amount: 7001 })).rejects.toThrow(/exceeds/i);
    await untouched();
  });

  it('takes exactly the whole balance', async () => {
    await punishKidCore(db, parent, { ...base, amount: 7000 });
    expect((await kid()).spendableBalance).toBe(0);
  });

  it('needs a known reason, and words for "other"', async () => {
    await expect(punishKidCore(db, parent, { ...base, reason: 'bad' as never })).rejects.toThrow(/reason/);
    await expect(punishKidCore(db, parent, { ...base, reason: undefined as never })).rejects.toThrow(/reason/);
    for (const note of ['', '   ', 'x'.repeat(501), undefined as never]) {
      await expect(punishKidCore(db, parent, { ...base, reason: 'other', note })).rejects.toThrow(/note/);
    }
    await untouched();
    await punishKidCore(db, parent, { ...base, reason: 'other', note: 'Rompió el vaso' });
    expect((await kid()).spendableBalance).toBe(4000);
  });

  it('only a parent of this family', async () => {
    await expect(punishKidCore(db, kidAuth, base)).rejects.toThrow(/parent/i);
    await expect(punishKidCore(db, undefined, base)).rejects.toThrow(/sign in/i);
    await expect(punishKidCore(db, foreignParent, base)).rejects.toThrow(/not a member/i);
    await untouched();
  });

  it('refuses malformed ids and a kid who does not exist', async () => {
    await expect(punishKidCore(db, parent, { ...base, requestId: '../credit_inv1' })).rejects.toThrow(/requestId/);
    await expect(punishKidCore(db, parent, { ...base, kidId: 'k1/../k2' })).rejects.toThrow(/kidId/);
    await expect(punishKidCore(db, parent, { ...base, kidId: 'nobody' })).rejects.toThrow(/not found/i);
    await untouched();
  });
});

describe('undoPunishmentCore', () => {
  it('returns it once, by either parent, and keeps the original', async () => {
    await punishKidCore(db, parent, base);
    await undoPunishmentCore(db, otherParent, undo);
    await undoPunishmentCore(db, parent, undo);
    expect(await kid()).toMatchObject({ spendableBalance: 7000, savingsBalance: 2000, mapSteps: 3 });
    const entry = (await db.doc('families/fam1/ledger/undo_punishment_req-0001').get()).data()!;
    expect(entry.at).toBeDefined();
    delete entry.at;
    expect(entry).toEqual({
      kidId: 'k1', type: 'punishment-undo', balance: 'spendable', amount: 3000,
      undoes: 'punishment_req-0001', createdBy: 'p2',
    });
    expect((await db.doc('families/fam1/ledger/punishment_req-0001').get()).get('amount')).toBe(3000);
  });

  it('two parents at the same moment return it once', async () => {
    await punishKidCore(db, parent, base);
    await Promise.all([undoPunishmentCore(db, parent, undo), undoPunishmentCore(db, otherParent, undo)]);
    expect((await kid()).spendableBalance).toBe(7000);
    expect(await ledger()).toHaveLength(2);
  });

  it('refuses anything that is not a punishment', async () => {
    const entry = { kidId: 'k1', balance: 'spendable', amount: 500, createdBy: 'p1' };
    await db.doc('families/fam1/ledger/credit_inv1').set({ ...entry, type: 'credit' });
    await db.doc('families/fam1/ledger/payout_req-0001').set({ ...entry, type: 'payout' });
    await db.doc('families/fam1/ledger/undo_x').set({ ...entry, type: 'punishment-undo' });
    for (const punishmentId of ['credit_inv1', 'payout_req-0001', 'undo_x']) {
      await expect(undoPunishmentCore(db, parent, { familyId: 'fam1', punishmentId }))
        .rejects.toMatchObject({ code: 'failed-precondition' });
    }
    await expect(undoPunishmentCore(db, parent, { familyId: 'fam1', punishmentId: 'punishment_none' }))
      .rejects.toMatchObject({ code: 'not-found' });
    await expect(undoPunishmentCore(db, parent, { familyId: 'fam1', punishmentId: 'a/b' })).rejects.toThrow(/punishmentId/);
    expect((await kid()).spendableBalance).toBe(7000);
  });

  it('only a parent of this family', async () => {
    await punishKidCore(db, parent, base);
    await expect(undoPunishmentCore(db, kidAuth, undo)).rejects.toThrow(/parent/i);
    await expect(undoPunishmentCore(db, undefined, undo)).rejects.toThrow(/sign in/i);
    await expect(undoPunishmentCore(db, foreignParent, undo)).rejects.toThrow(/not a member/i);
    expect((await kid()).spendableBalance).toBe(4000);
  });
});
