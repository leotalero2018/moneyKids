import { describe, it, beforeEach, afterAll, beforeAll } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { setupTestEnv, parentCtx, kidCtx, seed } from './helpers.js';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { HELPER_LINK_WINDOW_HOURS } from '@money-kids/shared';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });

const inMinutes = (m: number) => Timestamp.fromMillis(Date.now() + m * 60_000);
const session = (over: Record<string, unknown> = {}) => ({
  kidId: 'k1', activityId: 'act1', activityTitle: 'Lee un libro', lang: 'es', ageMode: '8-12',
  startedAt: inMinutes(-1), endsBy: inMinutes(4), invoiceId: null,
  flagged: false, flagReasons: [], seenByParentAt: null, ...over,
});
const invoice = (over: Record<string, unknown> = {}) => ({
  kidId: 'k1', activityId: 'act1', description: 'x', photoPaths: [], status: 'draft',
  requestedAmount: 5000, eventCount: 0, createdAt: serverTimestamp(), ...over,
});
const turn = (over: Record<string, unknown> = {}) => ({ who: 'kid', text: 'hola', at: serverTimestamp(), ...over });

beforeEach(async () => {
  await env.clearFirestore();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families/fam1'), { name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [] });
    await setDoc(doc(db, 'families/fam1/members/p1'), { role: 'parent', displayName: 'Leo' });
    await setDoc(doc(db, 'families/fam1/kids/k1'), { name: 'Mia', birthYear: 2016, spendableBalance: 0, savingsBalance: 0 });
    await setDoc(doc(db, 'families/fam1/kids/k2'), { name: 'Sib', birthYear: 2014, spendableBalance: 0, savingsBalance: 0 });
    await setDoc(doc(db, 'families/fam2'), { name: 'O', language: 'es', currency: 'COP', createdBy: 'p3', deductionRules: [] });
    await setDoc(doc(db, 'families/fam2/members/p3'), { role: 'parent', displayName: 'Other' });
    await setDoc(doc(db, 'families/fam1/helperSessions/s1'), session());
    await setDoc(doc(db, 'families/fam1/helperSessions/s2/turns/t000'), { who: 'kid', text: 'hola', at: Timestamp.now() });
    await setDoc(doc(db, 'families/fam1/helperSessions/sGrace'), session({ endsBy: inMinutes(-1) }));
    await setDoc(doc(db, 'families/fam1/invoices/invK2'), invoice({ kidId: 'k2' }));
    await setDoc(doc(db, 'families/fam1/helperSessions/s2'), session({ kidId: 'k2' }));
    await setDoc(doc(db, 'families/fam1/helperSessions/sOld'), session({ endsBy: inMinutes(-10) }));
    await setDoc(doc(db, 'families/fam1/helperSessions/sYesterday'), session({ startedAt: inMinutes(-(HELPER_LINK_WINDOW_HOURS * 60 + 5)), endsBy: inMinutes(-(HELPER_LINK_WINDOW_HOURS * 60)) }));
    await setDoc(doc(db, 'families/fam1/helperSessions/sAlmostADay'), session({ startedAt: inMinutes(-(HELPER_LINK_WINDOW_HOURS * 60 - 5)), endsBy: inMinutes(-(HELPER_LINK_WINDOW_HOURS * 60 - 10)) }));
    await setDoc(doc(db, 'families/fam1/invoices/inv1'), invoice());
    await setDoc(doc(db, 'families/fam1/invoices/inv2'), invoice());
    await setDoc(doc(db, 'families/fam1/invoices/invSib'), invoice({ kidId: 'k2' }));
    await setDoc(doc(db, 'families/fam1/invoices/invOther'), invoice({ activityId: 'act9' }));
  });
});

const consent = (over: Record<string, unknown> = {}) => ({
  byUid: 'p1', at: serverTimestamp(), textVersion: 1, ...over,
});

describe('helper switch on the kid doc', () => {
  it('parent can turn the helper on with a consent record by themselves', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { helperEnabled: true, helperConsent: consent() }));
    await assertSucceeds(updateDoc(doc(pdb, 'families/fam1/kids/k1'), { helperEnabled: false }));
  });

  it("parent consent with someone else's byUid is refused", async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const ref = doc(pdb, 'families/fam1/kids/k1');
    await assertFails(updateDoc(ref, { helperConsent: consent({ byUid: 'p2' }) }));
    await assertFails(updateDoc(ref, { helperConsent: consent({ at: Timestamp.fromMillis(1) }) }));
    await assertFails(updateDoc(ref, { helperConsent: consent({ textVersion: '1' }) }));
    await assertFails(updateDoc(ref, { helperConsent: { ...consent(), extra: 1 } }));
    await assertFails(updateDoc(ref, { helperEnabled: 'yes' }));
  });

  it('kid cannot write helperEnabled or helperConsent', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    const ref = doc(kdb, 'families/fam1/kids/k1');
    await assertFails(updateDoc(ref, { helperEnabled: true }));
    await assertFails(updateDoc(ref, { helperConsent: { byUid: 'kid_fam1_k1', at: serverTimestamp(), textVersion: 1 } }));
    await assertSucceeds(updateDoc(ref, { avatar: 'fox' }));
  });
});

describe('kid create cannot forge the helper switch', () => {
  const base = { name: 'New', birthYear: 2018, spendableBalance: 0, savingsBalance: 0 };
  it('ordinary kid create still passes; helper fields on create are refused', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(setDoc(doc(pdb, 'families/fam1/kids/k9'), base));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), { ...base, helperEnabled: true }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), { ...base, helperEnabled: false }));
    await assertFails(setDoc(doc(pdb, 'families/fam1/kids/k8'), {
      ...base, helperConsent: { byUid: 'p2', at: Timestamp.fromMillis(1), textVersion: 1 },
    }));
  });
});

describe('helper sessions', () => {
  it("kid reads own session, not a sibling's", async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(getDoc(doc(kdb, 'families/fam1/helperSessions/s1')));
    await assertFails(getDoc(doc(kdb, 'families/fam1/helperSessions/s2')));
    await assertSucceeds(getDocs(query(collection(kdb, 'families/fam1/helperSessions'), where('kidId', '==', 'k1'))));
    await assertFails(getDocs(collection(kdb, 'families/fam1/helperSessions')));
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(getDoc(doc(pdb, 'families/fam1/helperSessions/s2')));
    await assertSucceeds(getDocs(collection(pdb, 'families/fam1/helperSessions')));
  });

  it('nobody creates a session from the client', async () => {
    for (const db of [parentCtx(env, 'p1').firestore(), kidCtx(env, 'fam1', 'k1').firestore()]) {
      await assertFails(setDoc(doc(db, 'families/fam1/helperSessions/new'), session()));
      await assertFails(deleteDoc(doc(db, 'families/fam1/helperSessions/s1')));
    }
  });

  it('kid cannot set flagged', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(updateDoc(doc(kdb, 'families/fam1/helperSessions/s1'), { flagged: true }));
    await assertFails(updateDoc(doc(kdb, 'families/fam1/helperSessions/s1'), { flagged: true, invoiceId: 'inv1' }));
  });

  // Known limit, pinned on purpose: the phone reports every turn, so the rules
  // cannot tell a forged flag or helper line from a real one. If turns ever
  // come from the server, the first two lines must become assertFails.
  it("a kid can forge 'flag' and 'helper' turns, but only in their own open session", async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(setDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t010'), turn({ who: 'flag', text: 'inventado' })));
    await assertSucceeds(setDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t011'), turn({ who: 'helper', text: 'inventado' })));
    for (const who of ['flag', 'helper']) {
      await assertFails(setDoc(doc(kdb, 'families/fam1/helperSessions/s2/turns/t012'), turn({ who }))); // sibling's
      await assertFails(setDoc(doc(kdb, 'families/fam1/helperSessions/sOld/turns/t012'), turn({ who }))); // ended
    }
    // and what is written cannot be rewritten or removed
    await assertFails(updateDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t010'), { who: 'kid' }));
    await assertFails(deleteDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t010')));
  });

  it('kid links invoiceId once to own invoice of the same activity', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(updateDoc(doc(kdb, 'families/fam1/helperSessions/s1'), { invoiceId: 'inv1' }));
  });

  // both sides come from the shared constant, so the rules' own 24 cannot drift from it
  it('kid links a conversation from inside the link window, not one from before it', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(updateDoc(doc(kdb, 'families/fam1/helperSessions/sAlmostADay'), { invoiceId: 'inv1' }));
    await assertFails(updateDoc(doc(kdb, 'families/fam1/helperSessions/sYesterday'), { invoiceId: 'inv1' }));
  });

  it("kid cannot relink, or link a sibling's invoice, or another activity's invoice", async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    const ref = doc(kdb, 'families/fam1/helperSessions/s1');
    await assertFails(updateDoc(ref, { invoiceId: 'invSib' }));
    await assertFails(updateDoc(ref, { invoiceId: 'invOther' }));
    await assertFails(updateDoc(ref, { invoiceId: 'nope' }));
    await assertSucceeds(updateDoc(ref, { invoiceId: 'inv1' }));
    await assertFails(updateDoc(ref, { invoiceId: 'inv2' }));
    await assertFails(updateDoc(ref, { invoiceId: null }));
  });

  it('parent sets seenByParentAt to request.time only', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const ref = doc(pdb, 'families/fam1/helperSessions/s1');
    await assertFails(updateDoc(ref, { seenByParentAt: Timestamp.fromMillis(1) }));
    await assertFails(updateDoc(ref, { seenByParentAt: serverTimestamp(), invoiceId: 'inv1' }));
    await assertSucceeds(updateDoc(ref, { seenByParentAt: serverTimestamp() }));
  });

  it('parent cannot change flagged', async () => {
    const pdb = parentCtx(env, 'p1').firestore();
    const ref = doc(pdb, 'families/fam1/helperSessions/s1');
    await assertFails(updateDoc(ref, { flagged: true }));
    await assertFails(updateDoc(ref, { flagReasons: ['x'] }));
    await assertFails(updateDoc(ref, { flagged: true, seenByParentAt: serverTimestamp() }));
  });
});

describe('helper turns', () => {
  it('kid creates turn t000 in own open session', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(setDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t000'), turn()));
    await assertSucceeds(setDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t199'), turn({ who: 'helper' })));
    await assertSucceeds(getDoc(doc(kdb, 'families/fam1/helperSessions/s1/turns/t000')));
    const pdb = parentCtx(env, 'p1').firestore();
    await assertSucceeds(getDocs(collection(pdb, 'families/fam1/helperSessions/s1/turns')));
    await assertFails(setDoc(doc(pdb, 'families/fam1/helperSessions/s1/turns/t001'), turn()));
    const sib = kidCtx(env, 'fam1', 'k2').firestore();
    await assertFails(setDoc(doc(sib, 'families/fam1/helperSessions/s1/turns/t001'), turn()));
    await assertFails(getDoc(doc(sib, 'families/fam1/helperSessions/s1/turns/t000')));
  });

  it('kid cannot create a turn after endsBy + 2 min', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertFails(setDoc(doc(kdb, 'families/fam1/helperSessions/sOld/turns/t000'), turn()));
  });

  it("kid cannot create t200 or a 501-char turn or who:'parent'", async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    const t = (id: string, o = {}) => setDoc(doc(kdb, `families/fam1/helperSessions/s1/turns/${id}`), turn(o));
    await assertFails(t('t200'));
    await assertFails(t('x000'));
    await assertFails(t('t000', { text: 'a'.repeat(501) }));
    await assertFails(t('t000', { who: 'parent' }));
    await assertFails(t('t000', { at: Timestamp.fromMillis(1) }));
    await assertFails(t('t000', { extra: 1 }));
    await assertSucceeds(t('t000', { text: 'a'.repeat(500) }));
  });

  it('turns cannot be updated or deleted', async () => {
    await seed(env, async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'families/fam1/helperSessions/s1/turns/t000'), { who: 'kid', text: 'hola', at: Timestamp.now() });
    });
    for (const db of [kidCtx(env, 'fam1', 'k1').firestore(), parentCtx(env, 'p1').firestore()]) {
      const ref = doc(db, 'families/fam1/helperSessions/s1/turns/t000');
      await assertFails(updateDoc(ref, { text: 'otro' }));
      await assertFails(deleteDoc(ref));
    }
  });

  it('grace window: a turn 1 minute after endsBy is still accepted', async () => {
    const kdb = kidCtx(env, 'fam1', 'k1').firestore();
    await assertSucceeds(setDoc(doc(kdb, 'families/fam1/helperSessions/sGrace/turns/t000'), turn()));
  });
});

describe('helper isolation', () => {
  it("kid k2 cannot link an invoice on k1's session", async () => {
    const k2 = kidCtx(env, 'fam1', 'k2').firestore();
    await assertFails(updateDoc(doc(k2, 'families/fam1/helperSessions/s1'), { invoiceId: 'invK2' }));
    await assertFails(updateDoc(doc(k2, 'families/fam1/helperSessions/s1'), { invoiceId: 'inv1' }));
  });

  it('another family cannot read sessions or turns', async () => {
    const other = parentCtx(env, 'p3').firestore();
    const otherKid = kidCtx(env, 'fam2', 'k1').firestore();
    for (const db of [other, otherKid]) {
      await assertFails(getDoc(doc(db, 'families/fam1/helperSessions/s2')));
      await assertFails(getDocs(collection(db, 'families/fam1/helperSessions')));
      await assertFails(getDoc(doc(db, 'families/fam1/helperSessions/s2/turns/t000')));
      await assertFails(getDocs(collection(db, 'families/fam1/helperSessions/s2/turns')));
    }
  });
});
