// A kid may take back an invoice they sent by mistake (sent -> draft) as long
// as the parent has never answered it: the latest event must be the kid's own
// send from draft. Deleting a draft takes its (otherwise immutable) events with
// it, in the same batch, so no orphaned history remains.
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { kidCtx, parentCtx, seed, setupTestEnv } from './helpers.js';

const FAMILY = 'famTakeBack';
const INV = `families/${FAMILY}/invoices/inv1`;
const KID_UID = `kid_${FAMILY}_k1`;

let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `families/${FAMILY}`), {
      name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [],
    });
    await setDoc(doc(db, `families/${FAMILY}/members/p1`), { role: 'parent', displayName: 'Leo' });
    for (const k of ['k1', 'k2']) {
      await setDoc(doc(db, `families/${FAMILY}/kids/${k}`), {
        name: k, birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      });
    }
  });
});

/** Seeds inv1 for k1 with the given history; the last entry is its current status. */
async function seedHistory(history: { from: string; to: string }[], status: string): Promise<void> {
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, INV), {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [], status,
      requestedAmount: 5000, eventCount: history.length, createdAt: serverTimestamp(),
    });
    for (const [i, e] of history.entries()) {
      await setDoc(doc(db, `${INV}/events/e${i + 1}`), {
        ...e, actorUid: 'x', at: serverTimestamp(), kidId: 'k1',
        ...(e.to === 'sent' ? { requestedAmount: 5000 } : {}),
      });
    }
  });
}

function takeBack(ctx: RulesTestContext, next: number, uid: string, extra: Record<string, unknown> = {}) {
  const db = ctx.firestore();
  const batch = writeBatch(db);
  batch.update(doc(db, INV), { status: 'draft', eventCount: next, ...extra });
  batch.set(doc(db, `${INV}/events/e${next}`), {
    from: 'sent', to: 'draft', actorUid: uid, at: serverTimestamp(), note: '', kidId: 'k1',
  });
  return batch.commit();
}

function deleteAll(ctx: RulesTestContext, eventCount: number, keepInvoice = false) {
  const db = ctx.firestore();
  const batch = writeBatch(db);
  for (let i = 1; i <= eventCount; i++) batch.delete(doc(db, `${INV}/events/e${i}`));
  if (!keepInvoice) batch.delete(doc(db, INV));
  return batch.commit();
}

const kid = () => kidCtx(env, FAMILY, 'k1');
const sibling = () => kidCtx(env, FAMILY, 'k2');

describe('taking back a sent invoice', () => {
  it('lets the kid take back an invoice sent straight from draft', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }], 'sent');
    await assertSucceeds(takeBack(kid(), 2, KID_UID));
  });

  it('works again after a take-back and a second send', async () => {
    await seedHistory([
      { from: 'draft', to: 'sent' }, { from: 'sent', to: 'draft' }, { from: 'draft', to: 'sent' },
    ], 'sent');
    await assertSucceeds(takeBack(kid(), 4, KID_UID));
  });

  it('refuses once the parent has answered (re-sent after a return)', async () => {
    await seedHistory([
      { from: 'draft', to: 'sent' }, { from: 'sent', to: 'returned' }, { from: 'returned', to: 'sent' },
    ], 'sent');
    await assertFails(takeBack(kid(), 4, KID_UID));
  });

  it('refuses re-sent after a counter-offer', async () => {
    await seedHistory([
      { from: 'draft', to: 'sent' }, { from: 'sent', to: 'countered' }, { from: 'countered', to: 'sent' },
    ], 'sent');
    await assertFails(takeBack(kid(), 4, KID_UID));
  });

  it('refuses changing anything else in the same write', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }], 'sent');
    await assertFails(takeBack(kid(), 2, KID_UID, { requestedAmount: 9000 }));
  });

  it('refuses a sibling', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }], 'sent');
    await assertFails(takeBack(sibling(), 2, `kid_${FAMILY}_k2`));
  });

  it('refuses the parent', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }], 'sent');
    await assertFails(takeBack(parentCtx(env, 'p1'), 2, 'p1'));
  });

  it('refuses an approved invoice', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }, { from: 'sent', to: 'approved' }], 'approved');
    await assertFails(takeBack(kid(), 3, KID_UID));
  });
});

describe('deleting a draft with history', () => {
  it('lets the kid delete a taken-back draft together with its events', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }, { from: 'sent', to: 'draft' }], 'draft');
    await assertSucceeds(deleteAll(kid(), 2));
  });

  it('keeps events immutable while their invoice survives', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }, { from: 'sent', to: 'draft' }], 'draft');
    await assertFails(deleteAll(kid(), 2, true));
  });

  it('refuses deleting a sent invoice and its events', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }], 'sent');
    await assertFails(deleteAll(kid(), 1));
  });

  it('refuses a sibling', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }, { from: 'sent', to: 'draft' }], 'draft');
    await assertFails(deleteAll(sibling(), 2));
  });

  it('refuses the parent', async () => {
    await seedHistory([{ from: 'draft', to: 'sent' }, { from: 'sent', to: 'draft' }], 'draft');
    await assertFails(deleteAll(parentCtx(env, 'p1'), 2));
  });
});
