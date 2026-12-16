import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { notifyActivityRequestCore } from './notifyActivityRequest.js';
import { NotificationsUnfinishedError, type PushMessage, type SendResult } from './notifyInvoiceSent.js';

let db: Firestore;
const T0 = new Date('2026-12-16T15:00:00Z');
const device = (uid: string, id: string) => db.doc(`families/fam1/members/${uid}/devices/${id}`);
const phone = (token: string) => ({ token, createdAt: Timestamp.fromDate(T0), updatedAt: Timestamp.fromDate(T0) });
type Send = (token: string, message: PushMessage) => Promise<SendResult>;
const sender = (results: Record<string, SendResult> = {}) => vi.fn<Send>(async (t) => results[t] ?? 'sent');
const run = (send: Send, now = T0) => notifyActivityRequestCore(db, send, { familyId: 'fam1', requestId: 's1_0' }, () => now);

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

beforeEach(async () => {
  await db.recursiveDelete(db.doc('families/fam1'));
  await db.recursiveDelete(db.collection('notificationDeliveries'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP' });
  await db.doc('families/fam1/members/p1').set({ role: 'parent' });
  await db.doc('families/fam1/members/p2').set({ role: 'parent' });
  await db.doc('families/fam1/kids/k1').set({ name: 'mia' });
  await db.doc('families/fam1/activityRequests/s1_0').set({
    kidId: 'k1', searchId: 's1', index: 0, status: 'pending', createdAt: Timestamp.fromDate(T0),
    idea: { titleEs: 'Ahorra una semana', titleEn: 'Save for a week' },
  });
  await device('p1', 'd1').set(phone('t1'));
  await device('p2', 'd2').set(phone('t2'));
});

describe('notifyActivityRequestCore', () => {
  it('tells every parent phone once, with title, body and tag', async () => {
    const send = sender();
    await run(send);
    expect(send.mock.calls.map(([t]) => t).sort()).toEqual(['t1', 't2']);
    expect(send.mock.calls[0]![1]).toEqual({
      title: 'Mia pidió una actividad nueva', body: 'Ahorra una semana', requestId: 's1_0', tag: 'req-s1_0',
    });
  });

  it('speaks English to an English family', async () => {
    await db.doc('families/fam1').update({ language: 'en' });
    const send = sender();
    await run(send);
    expect(send.mock.calls[0]![1]).toMatchObject({ title: 'Mia asked for a new activity', body: 'Save for a week' });
  });

  it('a rerun does not resend to phones already told', async () => {
    const send = sender();
    await run(send);
    await run(send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('retries only the phone that failed', async () => {
    await expect(run(sender({ t2: 'retry' }))).rejects.toBeInstanceOf(NotificationsUnfinishedError);
    const again = sender();
    await run(again);
    expect(again.mock.calls.map(([t]) => t)).toEqual(['t2']);
  });

  it('keeps its delivery records apart from an invoice with the same ids', async () => {
    await run(sender());
    expect((await db.doc('notificationDeliveries/fam1_req_s1_0_d1').get()).get('state')).toBe('sent');
  });

  it('sends nothing for a request already decided or older than the give-up window', async () => {
    const send = sender();
    await db.doc('families/fam1/activityRequests/s1_0').update({ status: 'approved' });
    await run(send);
    await db.doc('families/fam1/activityRequests/s1_0').update({ status: 'pending' });
    await run(send, new Date(T0.getTime() + 61 * 60_000));
    expect(send).not.toHaveBeenCalled();
  });

  it('gives up on a request without createdAt instead of retrying forever', async () => {
    const send = sender();
    const { FieldValue } = await import('firebase-admin/firestore');
    await db.doc('families/fam1/activityRequests/s1_0').update({ createdAt: FieldValue.delete() });
    await run(send);
    expect(send).not.toHaveBeenCalled();
  });
});
