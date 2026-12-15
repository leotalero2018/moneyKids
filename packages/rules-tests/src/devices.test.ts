import { describe, it, beforeEach, afterAll, beforeAll } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { setupTestEnv, parentCtx, kidCtx, seed } from './helpers.js';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';

// A parent's phones: the push token decides where a kid's name, activity and
// amount are sent, so nobody but that parent may read or write it.
let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });

const ID = '3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b';
const OTHER_ID = '4f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b';
const DEVICES = 'families/fam1/members/p1/devices';
const good = (over: Record<string, unknown> = {}) => ({
  token: 'tok', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over,
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    for (const [fam, uids] of [['fam1', ['p1', 'p2']], ['fam2', ['p3']]] as const) {
      await setDoc(doc(db, `families/${fam}`), { name: 'T', language: 'es', currency: 'COP', createdBy: uids[0], deductionRules: [] });
      for (const uid of uids) await setDoc(doc(db, `families/${fam}/members/${uid}`), { role: 'parent', displayName: uid });
    }
    await setDoc(doc(db, 'families/fam1/kids/k1'), { name: 'Mia', birthYear: 2016, spendableBalance: 0, savingsBalance: 0 });
    await setDoc(doc(db, `${DEVICES}/${ID}`), { token: 'seeded', createdAt: new Date(1000), updatedAt: new Date(1000) });
    await setDoc(doc(db, 'notificationDeliveries/x'), { state: 'sent' });
  });
});

const p1 = () => parentCtx(env, 'p1').firestore() as unknown as Firestore;

describe('a parent\'s phones', () => {
  it('a parent manages their own', async () => {
    const db = p1();
    await assertSucceeds(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good()));
    await assertSucceeds(getDoc(doc(db, `${DEVICES}/${ID}`)));
    await assertSucceeds(getDocs(collection(db, DEVICES)));
    await assertSucceeds(updateDoc(doc(db, `${DEVICES}/${ID}`), { token: 'new', updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(db, `${DEVICES}/${ID}`)));
  });

  it('a parent can look for a phone that is not registered', async () => {
    await assertSucceeds(getDoc(doc(p1(), `${DEVICES}/${OTHER_ID}`)));
  });

  for (const [who, ctx] of [
    ['the other parent', () => parentCtx(env, 'p2')],
    ['a parent of another family', () => parentCtx(env, 'p3')],
    ['a kid of the family', () => kidCtx(env, 'fam1', 'k1')],
  ] as const) {
    it(`${who} cannot touch them`, async () => {
      const db = ctx().firestore() as unknown as Firestore;
      await assertFails(getDoc(doc(db, `${DEVICES}/${ID}`)));
      await assertFails(getDocs(collection(db, DEVICES)));
      await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good()));
      await assertFails(updateDoc(doc(db, `${DEVICES}/${ID}`), { token: 'evil', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(db, `${DEVICES}/${ID}`)));
    });
  }

  it('a kid cannot register a phone under their own uid', async () => {
    const db = kidCtx(env, 'fam1', 'k1').firestore() as unknown as Firestore;
    await assertFails(setDoc(doc(db, `families/fam1/members/kid_fam1_k1/devices/${ID}`), good()));
  });

  it('holds exactly the token and its two times', async () => {
    const db = p1();
    const { createdAt: _createdAt, ...noCreatedAt } = good();
    await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good({ name: 'x' })));
    await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), noCreatedAt));
    await assertFails(updateDoc(doc(db, `${DEVICES}/${ID}`), { name: 'x', updatedAt: serverTimestamp() }));
  });

  it('bounds the token', async () => {
    const db = p1();
    for (const token of ['', 'a'.repeat(4097), 5]) {
      await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good({ token })));
    }
    await assertSucceeds(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good({ token: 'a'.repeat(4096) })));
  });

  it('takes its times from the server', async () => {
    const db = p1();
    const old = new Date(0);
    await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good({ createdAt: old })));
    await assertFails(setDoc(doc(db, `${DEVICES}/${OTHER_ID}`), good({ updatedAt: old })));
    await assertFails(updateDoc(doc(db, `${DEVICES}/${ID}`), { token: 'new' }));
    await assertFails(updateDoc(doc(db, `${DEVICES}/${ID}`), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });

  it('is keyed by a UUID', async () => {
    await assertFails(setDoc(doc(p1(), `${DEVICES}/phone1`), good()));
  });
});

describe('delivery records', () => {
  it('are for the server only', async () => {
    for (const ctx of [parentCtx(env, 'p1'), kidCtx(env, 'fam1', 'k1')]) {
      const db = ctx.firestore() as unknown as Firestore;
      await assertFails(getDoc(doc(db, 'notificationDeliveries/x')));
      await assertFails(setDoc(doc(db, 'notificationDeliveries/y'), { state: 'sent' }));
    }
  });
});
