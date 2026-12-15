import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import {
  NotificationsUnfinishedError, notifyInvoiceSentCore, type PushMessage, type SendResult,
} from './notifyInvoiceSent.js';

let db: Firestore;
const SENT_AT = new Date('2026-12-15T15:00:00Z');
const MINUTE = 60_000;
const at = (minutes: number) => new Date(SENT_AT.getTime() + minutes * MINUTE);
const INVOICE = 'families/fam1/invoices/inv1';
const device = (uid: string, id: string) => db.doc(`families/fam1/members/${uid}/devices/${id}`);
const record = (eventId: string, deviceId: string) => db.doc(`notificationDeliveries/fam1_inv1_${eventId}_${deviceId}`);
const phone = (token: string, minutes = 0) => ({
  token, createdAt: Timestamp.fromDate(at(0)), updatedAt: Timestamp.fromDate(at(minutes)),
});

type Send = (token: string, message: PushMessage) => Promise<SendResult>;
const sender = (results: Record<string, SendResult> = {}) =>
  vi.fn<Send>(async (token) => results[token] ?? 'sent');
const tokens = (send: ReturnType<typeof sender>) => send.mock.calls.map(([token]) => token).sort();
const run = (send: Send, over: { eventId?: string; to?: string; now?: Date } = {}) => notifyInvoiceSentCore(
  db, send,
  { familyId: 'fam1', invoiceId: 'inv1', eventId: over.eventId ?? 'e1', to: over.to ?? 'sent', at: SENT_AT },
  () => over.now ?? at(0),
);

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

beforeEach(async () => {
  await db.recursiveDelete(db.doc('families/fam1'));
  await db.recursiveDelete(db.collection('notificationDeliveries'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP' });
  await db.doc('families/fam1/members/p1').set({ role: 'parent', displayName: 'Leo' });
  await db.doc('families/fam1/members/p2').set({ role: 'parent', displayName: 'Ana' });
  await db.doc('families/fam1/kids/k1').set({ name: 'mia', birthYear: 2019 });
  await db.doc('families/fam1/activities/act1').set({ titleEs: 'Lee un libro', titleEn: 'Read a book' });
  await db.doc(INVOICE).set({
    kidId: 'k1', activityId: 'act1', description: 'Leí mucho', status: 'sent', eventCount: 1, requestedAmount: 5000,
  });
  await device('p1', 'd1').set(phone('t1'));
  await device('p2', 'd2').set(phone('t2'));
});

describe('what the parent reads', () => {
  const firstMessage = (send: ReturnType<typeof sender>) => {
    const message = send.mock.calls[0]![1];
    return { ...message, body: message.body.replace(/ /g, ' ') };
  };

  it('tells every phone of every parent who sent what, for how much', async () => {
    const send = sender();
    expect(await run(send)).toEqual({ sent: 2, gone: 0 });
    expect(tokens(send)).toEqual(['t1', 't2']);
    expect(firstMessage(send)).toEqual({
      title: 'Mia te envió una factura', body: 'Lee un libro · $ 5.000', invoiceId: 'inv1', tag: 'inv1-e1',
    });
  });

  it('speaks English to an English family', async () => {
    await db.doc('families/fam1').update({ language: 'en', currency: 'USD' });
    const send = sender();
    await run(send);
    expect(firstMessage(send)).toMatchObject({ title: 'Mia sent you an invoice', body: 'Read a book · $50.00' });
  });

  it('uses the kid\'s own words when there is no activity, cut to 80 characters', async () => {
    await db.doc(INVOICE).update({ activityId: null, description: 'a'.repeat(1000) });
    const send = sender();
    await run(send);
    expect(firstMessage(send).body).toBe(`${'a'.repeat(79)}… · $ 5.000`);
  });

  it('leaves out an amount it cannot write, rather than telling nobody', async () => {
    await db.doc(INVOICE).update({ requestedAmount: 10.5 });
    const send = sender();
    expect(await run(send)).toEqual({ sent: 2, gone: 0 });
    expect(firstMessage(send).body).toBe('Lee un libro');
  });
});

describe('when it stays silent', () => {
  it.each(['draft', 'returned', 'countered', 'approved'])('a change to %s is not a send', async (to) => {
    const send = sender();
    await run(send, { to });
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['draft', 'returned', 'approved'])('the invoice is %s by now', async (status) => {
    await db.doc(INVOICE).update({ status, eventCount: 2 });
    const send = sender();
    await run(send);
    expect(send).not.toHaveBeenCalled();
  });

  it('the invoice was deleted', async () => {
    await db.doc(INVOICE).delete();
    const send = sender();
    expect(await run(send)).toEqual({ sent: 0, gone: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('a late e1 after a resend leaves it to e3', async () => {
    await db.doc(INVOICE).update({ eventCount: 3 });
    const send = sender();
    await run(send, { eventId: 'e1' });
    expect(send).not.toHaveBeenCalled();
    await run(send, { eventId: 'e3' });
    expect(tokens(send)).toEqual(['t1', 't2']);
  });

  it('an hour has passed', async () => {
    const send = sender();
    await run(send, { now: at(61) });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('delivery', () => {
  it('the same event twice notifies once', async () => {
    const send = sender();
    await run(send);
    await run(send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('a resend notifies again, as a notification of its own', async () => {
    const send = sender();
    await run(send);
    await db.doc(INVOICE).update({ eventCount: 3 });
    await run(send, { eventId: 'e3' });
    expect(send.mock.calls.map(([, m]) => m.tag).sort()).toEqual(['inv1-e1', 'inv1-e1', 'inv1-e3', 'inv1-e3']);
  });

  it('a temporary failure is retried for that phone only', async () => {
    await expect(run(sender({ t2: 'retry' }))).rejects.toBeInstanceOf(NotificationsUnfinishedError);
    const again = sender();
    await run(again);
    expect(tokens(again)).toEqual(['t2']);
  });

  it('a send that throws does not stop the other phone', async () => {
    const send = vi.fn<Send>(async (token) => { if (token === 't1') throw new Error('boom'); return 'sent'; });
    await expect(run(send)).rejects.toBeInstanceOf(NotificationsUnfinishedError);
    const again = sender();
    await run(again);
    expect(tokens(again)).toEqual(['t1']);
  });

  it('finishes the other phones before reporting one that broke', async () => {
    const told: string[] = [];
    const send = vi.fn<Send>(async (token) => {
      // the record vanishes, so saving t1's result fails while t2 is on its way
      if (token === 't1') await record('e1', 'd1').delete();
      else await new Promise((r) => { setTimeout(r, 300); });
      told.push(token);
      return 'sent';
    });
    await expect(run(send)).rejects.toBeInstanceOf(NotificationsUnfinishedError);
    expect(told).toEqual(['t1', 't2']);
    expect((await record('e1', 'd2').get()).get('state')).toBe('sent');
  });

  it('leaves a phone another run is sending to, and comes back for it', async () => {
    await record('e1', 'd1').set({ state: 'sending', attempts: 1, leaseUntil: Timestamp.fromDate(at(1)) });
    const send = sender();
    await expect(run(send)).rejects.toBeInstanceOf(NotificationsUnfinishedError);
    expect(tokens(send)).toEqual(['t2']);
  });

  it('takes over a run that died', async () => {
    await record('e1', 'd1').set({ state: 'sending', attempts: 1, leaseUntil: Timestamp.fromDate(new Date(SENT_AT.getTime() - 1000)) });
    const send = sender();
    await run(send);
    expect(tokens(send)).toEqual(['t1', 't2']);
    expect((await record('e1', 'd1').get()).data()).toMatchObject({ state: 'sent', attempts: 2 });
  });

  it('records hold nothing about the family, and expire in 30 days', async () => {
    await run(sender());
    const data = (await record('e1', 'd1').get()).data()!;
    expect(Object.keys(data).sort()).toEqual(['attempts', 'expiresAt', 'leaseUntil', 'state', 'updatedAt']);
    expect(data.expiresAt.toDate().toISOString()).toBe('2027-01-14T15:00:00.000Z');
  });
});

describe('phones', () => {
  it('forgets a phone whose token is dead', async () => {
    expect(await run(sender({ t1: 'gone' }))).toEqual({ sent: 1, gone: 1 });
    expect((await device('p1', 'd1').get()).exists).toBe(false);
    expect((await device('p2', 'd2').get()).exists).toBe(true);
    expect((await record('e1', 'd1').get()).get('state')).toBe('gone');
  });

  it('keeps a phone that renewed its token while the old one was failing', async () => {
    const send = vi.fn<Send>(async (token) => {
      if (token !== 't1') return 'sent';
      await device('p1', 'd1').update({ token: 't1b' });
      return 'gone';
    });
    await run(send);
    expect((await device('p1', 'd1').get()).get('token')).toBe('t1b');
  });

  it('keeps a phone after any other failure', async () => {
    await expect(run(sender({ t1: 'retry' }))).rejects.toThrow();
    expect((await device('p1', 'd1').get()).exists).toBe(true);
  });

  it('uses a parent\'s ten newest phones and drops the rest', async () => {
    await device('p1', 'd1').delete();
    for (let i = 1; i <= 12; i++) await device('p1', `n${i}`).set(phone(`n${i}`, i));
    const send = sender();
    await run(send);
    expect(tokens(send)).toEqual(['n10', 'n11', 'n12', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 't2']);
    expect((await device('p1', 'n2').get()).exists).toBe(false);
    expect((await device('p1', 'n3').get()).exists).toBe(true);
  });

  it('cleans up a runaway list of phones a part at a time', async () => {
    const batch = db.batch();
    for (let i = 1; i <= 60; i++) batch.set(device('p1', `n${i}`), phone(`n${i}`, i));
    await batch.commit();
    const send = sender();
    await run(send);
    expect(send).toHaveBeenCalledTimes(11); // p1's ten newest, and p2's
    // 61 with d1: the 50 newest were read, 40 of them dropped
    expect((await db.collection('families/fam1/members/p1/devices').count().get()).data().count).toBe(21);
  });

  // one phone, one device id: the first parent's token died when the second
  // turned notifications off and on again
  it.each([['p1', 'p2'], ['p2', 'p1']])('uses the newest token of a phone %s and %s share', async (first, second) => {
    await device('p1', 'd1').delete();
    await device('p2', 'd2').delete();
    await device(first, 'd1').set(phone('dead', 0));
    await device(second, 'd1').set(phone('live', 5));
    const send = sender({ dead: 'gone' });
    await run(send);
    expect(tokens(send)).toEqual(['live']);
    expect((await record('e1', 'd1').get()).get('state')).toBe('sent');
  });

  it('notifies one phone once when two parents use it', async () => {
    await device('p2', 'd2').update({ token: 't1' });
    const send = sender();
    await run(send);
    expect(tokens(send)).toEqual(['t1']);
  });
});
