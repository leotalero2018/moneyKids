import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { formatMinor } from '@money-kids/shared';

/** Everything that leaves for the push service. The phone builds the link from invoiceId. */
export interface PushMessage { title: string; body: string; invoiceId: string; tag: string }
export type SendResult = 'sent' | 'gone' | 'retry';
export type SendPush = (token: string, message: PushMessage) => Promise<SendResult>;

export interface InvoiceEvent {
  familyId: string; invoiceId: string; eventId: string; to: string; at: Date;
}

/** Thrown so the trigger runs again; phones already told are skipped then. */
export class NotificationsUnfinishedError extends Error {
  constructor(left: number) { super(`${left} phone(s) not notified yet`); }
}

const MAX_PHONES = 10;
const READ_PHONES = 50; // per parent and run, so a runaway list cannot slow a send
const MAX_TITLE = 80;
const LEASE_MS = 2 * 60_000; // longer than the function may run
const GIVE_UP_MS = 60 * 60_000;
const KEEP_RECORDS_MS = 30 * 24 * 60 * 60_000;

interface Phone { ref: DocumentReference; token: string }

const capitalize = (name: string): string => name.trim().split(/\s+/)
  .map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1)).join(' ');

function shorten(text: string): string {
  const chars = [...text.trim()];
  return chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join('')}…` : chars.join('');
}

/**
 * Every parent's phones, capped per parent. Two parents can share one phone, so
 * each phone (and each token) appears once, with its newest registration: an
 * older one may hold a dead token, and must not take the live one's place.
 */
async function phonesOf(db: Firestore, familyId: string): Promise<Phone[]> {
  const members = await db.collection(`families/${familyId}/members`).get();
  const all: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (const member of members.docs) {
    const devices = await member.ref.collection('devices').orderBy('updatedAt', 'desc').limit(READ_PHONES).get();
    // the rules cannot count documents, so the cap is kept here
    await Promise.all(devices.docs.slice(MAX_PHONES).map((d) => d.ref.delete()));
    all.push(...devices.docs.slice(0, MAX_PHONES));
  }
  all.sort((a, b) => (b.get('updatedAt') as Timestamp).toMillis() - (a.get('updatedAt') as Timestamp).toMillis());
  const seen = new Set<string>();
  const phones: Phone[] = [];
  for (const d of all) {
    const token = String(d.get('token'));
    if (seen.has(`id:${d.id}`) || seen.has(`token:${token}`)) continue;
    seen.add(`id:${d.id}`).add(`token:${token}`);
    phones.push({ ref: d.ref, token });
  }
  return phones;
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

/** Claims one phone, sends, and saves how it went. */
async function tell(
  db: Firestore, send: SendPush, phone: Phone, event: InvoiceEvent, message: PushMessage, now: () => Date,
): Promise<SendResult | 'finished'> {
  const record = db.doc(
    `notificationDeliveries/${event.familyId}_${event.invoiceId}_${event.eventId}_${phone.ref.id}`,
  );
  const claimed = await claim(db, record, now());
  if (claimed === 'finished') return 'finished';
  if (claimed === 'busy') return 'retry';
  const result = await send(phone.token, message).catch((): SendResult => 'retry');
  if (result === 'gone') await forget(db, phone);
  await record.update({
    state: result === 'retry' ? 'sending' : result,
    leaseUntil: null,
    updatedAt: Timestamp.fromDate(now()),
  });
  return result;
}

type Claim = 'claimed' | 'finished' | 'busy';

/** Takes one phone for this run, so a repeated trigger does not notify it twice. */
function claim(db: Firestore, record: DocumentReference, now: Date): Promise<Claim> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(record);
    if (snap.get('state') === 'sent' || snap.get('state') === 'gone') return 'finished';
    const lease = snap.get('leaseUntil') as Timestamp | null | undefined;
    if (lease && lease.toMillis() > now.getTime()) return 'busy';
    tx.set(record, {
      state: 'sending',
      attempts: (snap.get('attempts') ?? 0) + 1,
      leaseUntil: Timestamp.fromMillis(now.getTime() + LEASE_MS),
      updatedAt: Timestamp.fromDate(now),
      expiresAt: Timestamp.fromMillis(now.getTime() + KEEP_RECORDS_MS),
    });
    return 'claimed';
  });
}

/** Only if it still holds the dead token: the app may have renewed it meanwhile. */
function forget(db: Firestore, phone: Phone): Promise<void> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(phone.ref);
    if (snap.exists && snap.get('token') === phone.token) tx.delete(phone.ref);
  });
}

/**
 * Tells every parent phone that an invoice is waiting. Best effort and at
 * least once: if the server dies between the push and saving 'sent', that
 * phone is told twice.
 */
export async function notifyInvoiceSentCore(
  db: Firestore, send: SendPush, event: InvoiceEvent, now: () => Date,
): Promise<{ sent: number; gone: number }> {
  const done = { sent: 0, gone: 0 };
  if (event.to !== 'sent') return done;
  if (now().getTime() - event.at.getTime() > GIVE_UP_MS) {
    console.warn('gave up notifying', { invoiceId: event.invoiceId, eventId: event.eventId });
    return done;
  }
  const invoice = (await db.doc(`families/${event.familyId}/invoices/${event.invoiceId}`).get()).data();
  // the count too, not just the status: after a return and a resend the status
  // is 'sent' again, and the older event must leave it to the newer one
  if (invoice?.status !== 'sent' || `e${invoice.eventCount}` !== event.eventId) return done;

  const phones = await phonesOf(db, event.familyId);
  if (phones.length === 0) return done;
  const message = await messageFor(db, event, invoice);

  // one phone's trouble must not end the run: the instance may stop once this
  // returns, with other phones' pushes accepted but not saved as sent
  const results = await Promise.all(phones.map((phone) => (
    tell(db, send, phone, event, message, now).catch((e: unknown) => {
      console.warn('could not record a notification, will retry', {
        tag: message.tag, code: String((e as { code?: unknown } | null)?.code ?? 'unknown'),
      });
      return 'retry' as const;
    })
  )));

  done.sent = results.filter((r) => r === 'sent').length;
  done.gone = results.filter((r) => r === 'gone').length;
  const left = results.filter((r) => r === 'retry').length;
  if (left > 0) throw new NotificationsUnfinishedError(left);
  return done;
}
