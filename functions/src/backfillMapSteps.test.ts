import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { approveInvoiceCore } from './approval.js';

type Backfill = (db: Firestore, opts: { apply: boolean; log?: (line: string) => void }) =>
  Promise<{ kids: number; changed: number }>;

let db: Firestore;
let backfillMapSteps: Backfill;
const parentAuth = { uid: 'p1', token: {} } as never;
const quiet = () => {};

beforeAll(async () => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
  // a plain script outside this package: loaded by URL, so tsc does not look for types
  const url = new URL('../../scripts/backfill-map-steps.mjs', import.meta.url).href;
  backfillMapSteps = ((await import(url)) as { backfillMapSteps: Backfill }).backfillMapSteps;
});

async function seedFamily(familyId: string, kids: Record<string, string[]>) {
  await db.doc(`families/${familyId}`).set({ name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [] });
  await db.doc(`families/${familyId}/members/p1`).set({ role: 'parent', displayName: 'Leo' });
  for (const [kidId, statuses] of Object.entries(kids)) {
    await db.doc(`families/${familyId}/kids/${kidId}`).set({
      name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 700, savingsBalance: 0,
    });
    for (const [i, status] of statuses.entries()) {
      await db.doc(`families/${familyId}/invoices/${kidId}-${status}${i}`).set({
        kidId, activityId: null, description: 'x', photoPaths: [], status, requestedAmount: 1000, eventCount: 1,
      });
    }
  }
}
const steps = async (path: string) => (await db.doc(path).get()).get('mapSteps');

beforeEach(async () => {
  // the script walks every family, so leftovers of other test files would count
  await db.recursiveDelete(db.collection('families'));
  await seedFamily('fam1', { k1: ['approved', 'approved', 'approved', 'sent', 'returned'], k2: [] });
  await seedFamily('fam2', { k1: ['approved'] });
});

describe('backfillMapSteps', () => {
  it('sets each kid to their own approved count, and touches nothing else', async () => {
    expect(await backfillMapSteps(db, { apply: true, log: quiet })).toEqual({ kids: 3, changed: 3 });
    expect(await steps('families/fam1/kids/k1')).toBe(3);
    expect(await steps('families/fam1/kids/k2')).toBe(0);
    expect(await steps('families/fam2/kids/k1')).toBe(1);
    expect((await db.doc('families/fam1/kids/k1').get()).get('spendableBalance')).toBe(700);
  });

  it('a dry run writes nothing', async () => {
    expect(await backfillMapSteps(db, { apply: false, log: quiet })).toEqual({ kids: 3, changed: 3 });
    expect(await steps('families/fam1/kids/k1')).toBeUndefined();
    expect(await steps('families/fam1/kids/k2')).toBeUndefined();
    expect(await steps('families/fam2/kids/k1')).toBeUndefined();
  });

  it('running again changes nothing', async () => {
    await backfillMapSteps(db, { apply: true, log: quiet });
    expect(await backfillMapSteps(db, { apply: true, log: quiet })).toEqual({ kids: 3, changed: 0 });
  });

  it('corrects a wrong number instead of adding', async () => {
    await db.doc('families/fam1/kids/k1').update({ mapSteps: 1 });
    await backfillMapSteps(db, { apply: true, log: quiet });
    expect(await steps('families/fam1/kids/k1')).toBe(3);
  });

  it('an approval landing at the same time is not lost', async () => {
    await Promise.all([
      backfillMapSteps(db, { apply: true, log: quiet }),
      approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'k1-sent3' }),
    ]);
    expect(await steps('families/fam1/kids/k1')).toBe(4);
  });

  it("never logs a kid's name", async () => {
    const lines: string[] = [];
    await backfillMapSteps(db, { apply: true, log: (l) => lines.push(l) });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('Mia');
  });
});
