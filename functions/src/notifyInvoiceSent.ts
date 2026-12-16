import type { Firestore } from 'firebase-admin/firestore';
import { formatMinor } from '@money-kids/shared';
import {
  GIVE_UP_MS, capitalize, deliverToParents, shorten, type PushMessage, type SendPush,
} from './pushDelivery.js';

export { NotificationsUnfinishedError, phonesOf } from './pushDelivery.js';
export type { PushMessage, SendPush, SendResult } from './pushDelivery.js';

export interface InvoiceEvent {
  familyId: string; invoiceId: string; eventId: string; to: string; at: Date;
}

/** Empty if it cannot be written: failing here would tell nobody, however often it is retried. */
function amountText(minor: unknown, currency: unknown, locale: string): string {
  try {
    return formatMinor(minor as number, currency as string, locale);
  } catch {
    return '';
  }
}

async function messageFor(
  db: Firestore, event: InvoiceEvent, invoice: FirebaseFirestore.DocumentData,
): Promise<PushMessage> {
  const base = `families/${event.familyId}`;
  const [family, kid, activity] = await Promise.all([
    db.doc(base).get(),
    db.doc(`${base}/kids/${invoice.kidId}`).get(),
    invoice.activityId ? db.doc(`${base}/activities/${invoice.activityId}`).get() : null,
  ]);
  const isEs = family.get('language') !== 'en';
  const name = capitalize(String(kid.get('name') ?? '')) || (isEs ? 'Tu hijo' : 'Your kid');
  const what = activity?.get(isEs ? 'titleEs' : 'titleEn') ?? invoice.description ?? '';
  const amount = amountText(invoice.requestedAmount, family.get('currency'), isEs ? 'es-CO' : 'en-US');
  return {
    title: isEs ? `${name} te envió una factura` : `${name} sent you an invoice`,
    body: [shorten(String(what)), amount].filter(Boolean).join(' · '),
    invoiceId: event.invoiceId,
    tag: `${event.invoiceId}-${event.eventId}`,
  };
}

/**
 * Tells every parent phone that an invoice is waiting. Best effort and at
 * least once: if the server dies between the push and saving 'sent', that
 * phone is told twice.
 */
export async function notifyInvoiceSentCore(
  db: Firestore, send: SendPush, event: InvoiceEvent, now: () => Date,
): Promise<{ sent: number; gone: number }> {
  const none = { sent: 0, gone: 0 };
  if (event.to !== 'sent') return none;
  if (now().getTime() - event.at.getTime() > GIVE_UP_MS) {
    console.warn('gave up notifying', { invoiceId: event.invoiceId, eventId: event.eventId });
    return none;
  }
  const invoice = (await db.doc(`families/${event.familyId}/invoices/${event.invoiceId}`).get()).data();
  // the count too, not just the status: after a return and a resend the status
  // is 'sent' again, and the older event must leave it to the newer one
  if (invoice?.status !== 'sent' || `e${invoice.eventCount}` !== event.eventId) return none;

  const message = await messageFor(db, event, invoice);
  return deliverToParents(
    db, send, event.familyId, `${event.familyId}_${event.invoiceId}_${event.eventId}`, message, now,
  );
}
