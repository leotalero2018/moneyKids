import { describe, it, expect, beforeEach } from 'vitest';
import { doc, getDocFromServer, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { HELPER_LINK_WINDOW_HOURS } from '@money-kids/shared';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from './callables.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { createDraft, sendInvoice } from './kidInvoice.js';
import type { InvoiceDoc } from './invoiceActions.js';
import {
  appendTurn, linkHelperSessions, sessionsQuery, turnsQuery, toHelperSession, toHelperTurn,
} from './helperSessions.js';

const familyId = 'famHelper';

async function seedKidSession(): Promise<void> {
  await signInTestParent('helperparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), {
    role: 'parent', displayName: 'Leo',
  });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  for (const [id, name] of [['k1', 'Mia'], ['k2', 'Sib']] as const) {
    await seedDoc(`families/${familyId}/kids/${id}`, {
      name, birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
  }
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
}

async function seedSession(
  id: string, over: Record<string, string | boolean | string[] | Date | null> = {},
): Promise<void> {
  const now = Date.now();
  await seedDoc(`families/${familyId}/helperSessions/${id}`, {
    kidId: 'k1', activityId: 'a1', activityTitle: 'Leer', lang: 'es', ageMode: 'kid',
    startedAt: new Date(now - 60_000), endsBy: new Date(now + 240_000),
    invoiceId: null, flagged: false, flagReasons: [], seenByParentAt: null,
    ...over,
  });
}

beforeEach(async () => {
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  await seedKidSession();
});

describe('appendTurn', () => {
  it('writes t000 then t001', async () => {
    const fb = kidBundle();
    await seedSession('s1');
    await appendTurn(fb, familyId, 's1', 0, 'kid', 'hola');
    await appendTurn(fb, familyId, 's1', 1, 'helper', 'hola, ¿qué hiciste?');
    const snap = await getDocsFromServer(turnsQuery(fb.db, familyId, 's1'));
    expect(snap.docs.map((d) => d.id)).toEqual(['t000', 't001']);
    const turns = snap.docs.map(toHelperTurn);
    expect(turns[0]).toMatchObject({ who: 'kid', text: 'hola' });
    expect(turns[0]?.at).toBeInstanceOf(Date);
  });

  it('trims a 600-char text to 500', async () => {
    const fb = kidBundle();
    await seedSession('s1');
    await appendTurn(fb, familyId, 's1', 0, 'kid', 'x'.repeat(600));
    const snap = await getDocFromServer(
      doc(fb.db, `families/${familyId}/helperSessions/s1/turns/t000`),
    );
    expect((snap.get('text') as string).length).toBe(500);
  });
});

describe('linkHelperSessions', () => {
  async function seedAll(): Promise<void> {
    await seedSession('mine');
    await seedSession('otherActivity', { activityId: 'a2' });
    await seedSession('alreadyLinked', { invoiceId: 'old' });
    await seedSession('sibling', { kidId: 'k2' });
  }
  async function makeInvoice(activityId: string | null): Promise<string> {
    const { id, written } = createDraft(kidBundle(), {
      familyId, kidId: 'k1', activityId, description: 'hice', requestedAmount: 1000,
    });
    await written;
    return id;
  }

  it("links only this kid's unlinked sessions of that activity", async () => {
    await seedAll();
    const invoiceId = await makeInvoice('a1');
    const n = await linkHelperSessions(kidBundle(), {
      familyId, kidId: 'k1', activityId: 'a1', invoiceId,
    });
    expect(n).toBe(1);
    const get = async (s: string) =>
      (await getDocFromServer(doc(parentFb.db, `families/${familyId}/helperSessions/${s}`)))
        .get('invoiceId');
    expect(await get('mine')).toBe(invoiceId);
    expect(await get('otherActivity')).toBeNull();
    expect(await get('alreadyLinked')).toBe('old');
    expect(await get('sibling')).toBeNull();
  });

  it('links a conversation from just inside the 24-hour window, by the given clock', async () => {
    await seedSession('almost', { startedAt: new Date(Date.now() - (HELPER_LINK_WINDOW_HOURS - 1) * 3600e3) });
    const invoiceId = await makeInvoice('a1');
    const args = { familyId, kidId: 'k1', activityId: 'a1', invoiceId };
    expect(await linkHelperSessions(kidBundle(), { ...args, now: new Date(Date.now() + 2 * 3600e3) })).toBe(0);
    expect(await linkHelperSessions(kidBundle(), args)).toBe(1);
  });

  it('leaves an older conversation about the same activity unlinked', async () => {
    await seedSession('recent');
    await seedSession('lastWeek', { startedAt: new Date(Date.now() - 7 * 24 * 3600e3), endsBy: new Date(Date.now() - 7 * 24 * 3600e3 + 300e3) });
    const invoiceId = await makeInvoice('a1');
    expect(await linkHelperSessions(kidBundle(), { familyId, kidId: 'k1', activityId: 'a1', invoiceId })).toBe(1);
    const get = async (s: string) =>
      (await getDocFromServer(doc(parentFb.db, `families/${familyId}/helperSessions/${s}`))).get('invoiceId');
    expect(await get('recent')).toBe(invoiceId);
    expect(await get('lastWeek')).toBeNull();
  });

  it('a repeated activity: each invoice gets only the conversations since the one before', async () => {
    const args = { familyId, kidId: 'k1', activityId: 'a1' };
    const linked = async (s: string) =>
      (await getDocFromServer(doc(parentFb.db, `families/${familyId}/helperSessions/${s}`))).get('invoiceId');
    await seedSession('first');
    const inv1 = await makeInvoice('a1');
    expect(await linkHelperSessions(kidBundle(), { ...args, invoiceId: inv1 })).toBe(1);
    await seedSession('second');
    const inv2 = await makeInvoice('a1');
    expect(await linkHelperSessions(kidBundle(), { ...args, invoiceId: inv2 })).toBe(1);
    expect(await linked('first')).toBe(inv1);
    expect(await linked('second')).toBe(inv2);
  });

  it('calling linkHelperSessions twice links each session once', async () => {
    await seedAll();
    const invoiceId = await makeInvoice('a1');
    const args = { familyId, kidId: 'k1', activityId: 'a1', invoiceId };
    expect(await linkHelperSessions(kidBundle(), args)).toBe(1);
    expect(await linkHelperSessions(kidBundle(), args)).toBe(0);
  });

  it('sendInvoice for an activity links its sessions', async () => {
    await seedSession('mine');
    const fb = kidBundle();
    const invoiceId = await makeInvoice('a1');
    const snap = await getDocFromServer(doc(fb.db, `families/${familyId}/invoices/${invoiceId}`));
    await sendInvoice(fb, { familyId, invoice: { ...snap.data(), id: snap.id } as InvoiceDoc });
    const s = await getDocFromServer(doc(parentFb.db, `families/${familyId}/helperSessions/mine`));
    expect(s.get('invoiceId')).toBe(invoiceId);
  });
});

describe('sessionsQuery', () => {
  it('forKidWeek returns only sessions inside the week, newest first', async () => {
    const wk = new Date('2026-12-07T05:00:00Z');
    const end = new Date('2026-12-14T05:00:00Z');
    const at = (d: string) => new Date(d);
    await seedSession('before', { startedAt: at('2026-12-06T10:00:00Z') });
    await seedSession('mon', { startedAt: at('2026-12-07T10:00:00Z') });
    await seedSession('wed', { startedAt: at('2026-12-09T10:00:00Z') });
    await seedSession('next', { startedAt: at('2026-12-14T05:00:00Z') });
    await seedSession('sib', { kidId: 'k2', startedAt: at('2026-12-08T10:00:00Z') });
    const snap = await getDocsFromServer(
      sessionsQuery.forKidWeek(parentFb.db, familyId, 'k1', wk, end),
    );
    const list = snap.docs.map(toHelperSession);
    expect(list.map((s) => s.id)).toEqual(['wed', 'mon']);
    expect(list[0]?.startedAt).toBeInstanceOf(Date);
  });
});
