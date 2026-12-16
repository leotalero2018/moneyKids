import { describe, it, beforeEach, afterAll, beforeAll } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { setupTestEnv, parentCtx, kidCtx, seed } from './helpers.js';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });

const idea = { titleEs: 'x', titleEn: 'x', descriptionEs: 'x', descriptionEn: 'x', category: 'learn', icon: 'book', suggestedPrice: 5000 };
const search = (kidId: string) => ({ kidId, topic: 'dinos', category: null, source: 'ai', ideas: [idea], createdAt: Timestamp.now() });
const request = (kidId: string, searchId: string) => ({
  kidId, searchId, index: 0, idea, status: 'pending', createdAt: Timestamp.now(),
  decidedBy: null, decidedAt: null, activityId: null,
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families/fam1'), { name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [] });
    await setDoc(doc(db, 'families/fam1/members/p1'), { role: 'parent', displayName: 'Leo' });
    await setDoc(doc(db, 'families/fam1/kids/k1'), { name: 'Mia', birthYear: 2016, spendableBalance: 0, savingsBalance: 0 });
    await setDoc(doc(db, 'families/fam1/kids/k2'), { name: 'Sib', birthYear: 2014, spendableBalance: 0, savingsBalance: 0 });
    await setDoc(doc(db, 'families/fam1/ideaSearches/s1'), search('k1'));
    await setDoc(doc(db, 'families/fam1/ideaSearches/s2'), search('k2'));
    await setDoc(doc(db, 'families/fam1/activityRequests/s1_0'), request('k1', 's1'));
    await setDoc(doc(db, 'families/fam1/activityRequests/s2_0'), request('k2', 's2'));
    await setDoc(doc(db, 'families/fam1/ideaUsage/k1_2026-12-16'), { searches: 1, requests: 0 });
  });
});

const consent = (over: Record<string, unknown> = {}) => ({
  byUid: 'p1', at: serverTimestamp(), textVersion: 1, ...over,
});

describe('ideas switch on the kid doc', () => {
  it('parent can turn ideas on with their own consent record', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const ref = doc(pdb, 'families/fam1/kids/k1');
    await assertSucceeds(updateDoc(ref, { ideasEnabled: true, ideasConsent: consent() }));
    await assertSucceeds(updateDoc(ref, { ideasEnabled: false }));
  });

  it('malformed or forged consent is refused', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const ref = doc(pdb, 'families/fam1/kids/k1');
    await assertFails(updateDoc(ref, { ideasConsent: consent({ byUid: 'p2' }) }));
    await assertFails(updateDoc(ref, { ideasConsent: consent({ at: Timestamp.fromMillis(1) }) }));
    await assertFails(updateDoc(ref, { ideasConsent: consent({ textVersion: '1' }) }));
    await assertFails(updateDoc(ref, { ideasConsent: { ...consent(), extra: 1 } }));
    await assertFails(updateDoc(ref, { ideasEnabled: 'yes' }));
  });

  it('kid cannot write ideasEnabled or ideasConsent', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    const ref = doc(kdb, 'families/fam1/kids/k1');
    await assertFails(updateDoc(ref, { ideasEnabled: true }));
    await assertFails(updateDoc(ref, { ideasConsent: { byUid: 'kid_fam1_k1', at: serverTimestamp(), textVersion: 1 } }));
    await assertSucceeds(updateDoc(ref, { avatar: 'fox' }));
  });

  it('kid create cannot forge the switch', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const base = { name: 'New', birthYear: 2018, spendableBalance: 0, savingsBalance: 0 };
    await assertSucceeds(setDoc(doc(pdb, 'families/fam1/kids/k9'), base));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), { ...base, ideasEnabled: true }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), { ...base, ideasEnabled: false }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), {
      ...base, ideasConsent: { byUid: 'p1', at: Timestamp.now(), textVersion: 1 },
    }));
  });
});

describe.each([
  ['ideaSearches', 's1', 's2'],
  ['activityRequests', 's1_0', 's2_0'],
])('%s', (col, own, sib) => {
  it('parent reads all; kid reads own only', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(getDoc(doc(pdb, `families/fam1/${col}/${sib}`)));
    await assertSucceeds(getDocs(collection(pdb, `families/fam1/${col}`)));
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(getDoc(doc(kdb, `families/fam1/${col}/${own}`)));
    await assertFails(getDoc(doc(kdb, `families/fam1/${col}/${sib}`)));
    await assertSucceeds(getDocs(query(collection(kdb, `families/fam1/${col}`), where('kidId', '==', 'k1'))));
    await assertFails(getDocs(query(collection(kdb, `families/fam1/${col}`), where('kidId', '==', 'k2'))));
    await assertFails(getDocs(collection(kdb, `families/fam1/${col}`)));
  });

  it('no client writes', async () => {
    for (const db of [parentCtx(env, 'p1').firestore(), kidCtx(env, 'fam1', 'k1').firestore()]) {
      await assertFails(setDoc(doc(db, `families/fam1/${col}/new`), { kidId: 'k1' }));
      await assertFails(updateDoc(doc(db, `families/fam1/${col}/${own}`), { status: 'approved' }));
      await assertFails(deleteDoc(doc(db, `families/fam1/${col}/${own}`)));
    }
  });
});

describe('ideaUsage', () => {
  it('is server only', async () => {
    for (const db of [parentCtx(env, 'p1').firestore(), kidCtx(env, 'fam1', 'k1').firestore()]) {
      const ref = doc(db, 'families/fam1/ideaUsage/k1_2026-12-16');
      await assertFails(getDoc(ref));
      await assertFails(getDocs(collection(db, 'families/fam1/ideaUsage')));
      await assertFails(setDoc(ref, { searches: 0, requests: 0 }));
      await assertFails(updateDoc(ref, { searches: 0 }));
      await assertFails(deleteDoc(ref));
    }
  });
});
