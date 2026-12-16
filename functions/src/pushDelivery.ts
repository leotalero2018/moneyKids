import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';

/** Everything that leaves for the push service. The phone builds the link from invoiceId or requestId. */
export interface PushMessage {
  title: string; body: string; tag: string; invoiceId?: string; requestId?: string;
}
export type SendResult = 'sent' | 'gone' | 'retry';
export type SendPush = (token: string, message: PushMessage) => Promise<SendResult>;

/** Thrown so the trigger runs again; phones already told are skipped then. */
export class NotificationsUnfinishedError extends Error {
  constructor(left: number) { super(`${left} phone(s) not notified yet`); }
}

const MAX_PHONES = 10;
const READ_PHONES = 50; // per parent and run, so a runaway list cannot slow a send
const LEASE_MS = 2 * 60_000; // longer than the function may run
export const GIVE_UP_MS = 60 * 60_000;
const KEEP_RECORDS_MS = 30 * 24 * 60 * 60_000;

interface Phone { ref: DocumentReference; token: string }

export const capitalize = (name: string): string => name.trim().split(/\s+/)
  .map((word) => word.charAt(0).toLocaleUpperCase() + word.slice(1)).join(' ');

const MAX_TITLE = 80;
export function shorten(text: string): string {
  const chars = [...text.trim()];
  return chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join('')}…` : chars.join('');
}

/**
 * Every parent's phones, capped per parent. Two parents can share one phone, so
 * each phone (and each token) appears once, with its newest registration: an
 * older one may hold a dead token, and must not take the live one's place.
 */
export async function phonesOf(db: Firestore, familyId: string): Promise<Phone[]> {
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

/** Claims one phone, sends, and saves how it went. */
async function tell(
  db: Firestore, send: SendPush, phone: Phone, recordKey: string, message: PushMessage, now: () => Date,
): Promise<SendResult | 'finished'> {
  const record = db.doc(`notificationDeliveries/${recordKey}_${phone.ref.id}`);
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
 * Sends one message to every parent phone, one delivery record per phone under
 * `recordKey` (so a rerun skips phones already told). Throws
 * NotificationsUnfinishedError when some phone must be tried again.
 */
export async function deliverToParents(
  db: Firestore, send: SendPush, familyId: string, recordKey: string, message: PushMessage, now: () => Date,
): Promise<{ sent: number; gone: number }> {
  const phones = await phonesOf(db, familyId);
  // one phone's trouble must not end the run: the instance may stop once this
  // returns, with other phones' pushes accepted but not saved as sent
  const results = await Promise.all(phones.map((phone) => (
    tell(db, send, phone, recordKey, message, now).catch((e: unknown) => {
      console.warn('could not record a notification, will retry', {
        tag: message.tag, code: String((e as { code?: unknown } | null)?.code ?? 'unknown'),
      });
      return 'retry' as const;
    })
  )));
  const done = {
    sent: results.filter((r) => r === 'sent').length,
    gone: results.filter((r) => r === 'gone').length,
  };
  const left = results.filter((r) => r === 'retry').length;
  if (left > 0) throw new NotificationsUnfinishedError(left);
  return done;
}
