// The invoice state machine lives in @money-kids/shared and is enforced in
// three places: the callables, the app, and these rules. The rules express it
// as literal status comparisons, so nothing structurally ties them to the
// table — this test does, by driving every assertion from the table itself.
//
// Adding a transition to shared without updating the rules fails here, and so
// does a rule that permits a transition the table does not.
//
// One honest limit: assertFails cannot distinguish "denied by the status-pair
// rule" from "denied by some other validation on the same write". A rule that
// wrongly permitted draft->countered but happened to trip on counterOffer
// field validation would still pass. The suite proves the rules deny
// everything the table denies, not always for the reason intended.
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  INVOICE_STATUSES,
  KID_EDITABLE,
  TRANSITIONS,
  canTransition,
  type Actor,
  type InvoiceStatus,
} from '@money-kids/shared';
import type { RulesTestContext, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { kidCtx, parentCtx, seed, setupTestEnv } from './helpers.js';

const FAMILY = 'famTransitions';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await setupTestEnv();
});
afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `families/${FAMILY}`), {
      name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [],
    });
    await setDoc(doc(db, `families/${FAMILY}/members/p1`), { role: 'parent', displayName: 'Leo' });
    await setDoc(doc(db, `families/${FAMILY}/kids/k1`), {
      name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
  });
});

const baseCount = (status: InvoiceStatus): number => (status === 'sent' ? 1 : 0);

async function seedInvoice(status: InvoiceStatus): Promise<void> {
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `families/${FAMILY}/invoices/inv1`), {
      kidId: 'k1', activityId: null, description: 'test', photoPaths: [],
      status, requestedAmount: 5000, eventCount: baseCount(status), createdAt: serverTimestamp(),
      // A countered invoice always carries the parent's offer in production.
      // Seeding one without it would evaluate any rule that reads
      // counterOffer against a shape that never occurs for real — the wrong
      // direction to be sloppy in, in a codebase where dereferencing possibly
      // missing data in rules has already caused a terminal listener bug.
      ...(status === 'countered'
        ? { counterOffer: { amount: 4000, parentId: 'p1', at: serverTimestamp() } }
        : {}),
    });
    // A sent invoice always carries the send that put it there; the kid's
    // take-back rule reads it (only a send straight from draft can be taken
    // back), so seeding none would test a shape that never occurs.
    if (status === 'sent') {
      await setDoc(doc(db, `families/${FAMILY}/invoices/inv1/events/e1`), {
        from: 'draft', to: 'sent', actorUid: 'kid_famTransitions_k1', at: serverTimestamp(),
        kidId: 'k1', requestedAmount: 5000,
      });
    }
  });
}

/**
 * Attempts `from -> to` as `actor`, shaped the way the app would write it: the
 * invoice update and its event doc in one batch, which is what the rules
 * require. Returns nothing; the caller asserts on the promise.
 */
function attempt(ctx: RulesTestContext, actor: Actor, from: InvoiceStatus, to: InvoiceStatus): Promise<void> {
  const db = ctx.firestore();
  const batch = writeBatch(db);
  const next = baseCount(from) + 1;
  const update: Record<string, unknown> = { status: to, eventCount: next };
  // counterOffer is a validated map, not a scalar: the kid reads it as the
  // amount they may accept, so the rules pin its shape
  if (to === 'countered') {
    update.counterOffer = { amount: 4000, parentId: 'p1', at: serverTimestamp() };
  }
  batch.update(doc(db, `families/${FAMILY}/invoices/inv1`), update);

  const event: Record<string, unknown> = {
    from, to, actorUid: actor === 'kid' ? 'kid_famTransitions_k1' : 'p1', at: serverTimestamp(), kidId: 'k1',
  };
  // requestedAmount belongs to 'sent' events only, and must match the invoice
  if (to === 'sent') event.requestedAmount = 5000;
  batch.set(doc(db, `families/${FAMILY}/invoices/inv1/events/e${next}`), event);
  return batch.commit();
}

const ctxFor = (actor: Actor) => (actor === 'kid' ? kidCtx(env, FAMILY, 'k1') : parentCtx(env, 'p1'));

describe('firestore rules conform to the shared invoice state machine', () => {
  it('has transitions to check, so the matrix below is not vacuous', () => {
    expect(TRANSITIONS.length).toBeGreaterThan(0);
    expect(TRANSITIONS.some((t) => t.actors.includes('kid'))).toBe(true);
    expect(TRANSITIONS.some((t) => t.actors.includes('parent'))).toBe(true);
  });

  // Only kid and parent write through the rules; server transitions go through
  // callables, which bypass rules and are covered in functions/.
  for (const actor of ['kid', 'parent'] as const) {
    for (const from of INVOICE_STATUSES) {
      for (const to of INVOICE_STATUSES) {
        if (from === to) continue; // the rules reject from == to outright
        const allowed = canTransition(from, to, actor);
        it(`${actor} ${allowed ? 'may' : 'may not'} move an invoice ${from} -> ${to}`, async () => {
          await seedInvoice(from);
          const run = attempt(ctxFor(actor), actor, from, to);
          await (allowed ? assertSucceeds(run) : assertFails(run));
        });
      }
    }
  }
});

describe('firestore rules conform to KID_EDITABLE', () => {
  // The transition matrix above covers status *pairs*. The rules carry a
  // second literal list governing which statuses let a kid edit an invoice's
  // fields in place (firestore.rules: `inv().status in [...]`), and nothing
  // tied it to KID_EDITABLE — the last of the copies this work set out to
  // unify. Driven by the shared value so removing countered->sent, which would
  // make countered invoices read-only, fails here too.
  it('has editable and non-editable statuses to check', () => {
    expect(KID_EDITABLE.length).toBeGreaterThan(0);
    expect(KID_EDITABLE.length).toBeLessThan(INVOICE_STATUSES.length);
  });

  for (const status of INVOICE_STATUSES) {
    const editable = KID_EDITABLE.includes(status);
    it(`a kid ${editable ? 'may' : 'may not'} edit an invoice in status "${status}"`, async () => {
      await seedInvoice(status);
      const db = kidCtx(env, FAMILY, 'k1').firestore();
      const run = updateDoc(doc(db, `families/${FAMILY}/invoices/inv1`), {
        description: 'texto corregido',
      });
      await (editable ? assertSucceeds(run) : assertFails(run));
    });
  }
});
