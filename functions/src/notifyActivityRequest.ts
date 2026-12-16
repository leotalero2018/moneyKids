import type { Firestore } from 'firebase-admin/firestore';
import {
  GIVE_UP_MS, capitalize, deliverToParents, shorten, type SendPush,
} from './pushDelivery.js';

/**
 * Tells every parent phone that a kid asked for a new activity. Same delivery
 * records, lease and retry as the invoice push (see pushDelivery.ts), keyed
 * `req_` so they never meet an invoice's.
 */
export async function notifyActivityRequestCore(
  db: Firestore, send: SendPush, ids: { familyId: string; requestId: string }, now: () => Date = () => new Date(),
): Promise<void> {
  const { familyId, requestId } = ids;
  const base = `families/${familyId}`;
  const request = (await db.doc(`${base}/activityRequests/${requestId}`).get()).data();
  if (!request || request.status !== 'pending') return; // decided or gone before we ran
  const created = request.createdAt?.toDate?.() as Date | undefined;
  // the server always writes createdAt; without one the age is unknown, so give up
  if (!created || now().getTime() - created.getTime() > GIVE_UP_MS) {
    console.warn('gave up notifying', { requestId });
    return;
  }
  const [family, kid] = await Promise.all([db.doc(base).get(), db.doc(`${base}/kids/${request.kidId}`).get()]);
  const isEs = family.get('language') !== 'en';
  const name = capitalize(String(kid.get('name') ?? '')) || (isEs ? 'Tu hijo' : 'Your kid');
  const idea = (request.idea ?? {}) as Record<string, unknown>;
  await deliverToParents(db, send, familyId, `${familyId}_req_${requestId}`, {
    title: isEs ? `${name} pidió una actividad nueva` : `${name} asked for a new activity`,
    body: shorten(String(idea[isEs ? 'titleEs' : 'titleEn'] ?? '')),
    requestId,
    tag: `req-${requestId}`,
  }, now);
}
