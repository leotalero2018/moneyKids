import {
  deleteDoc, doc, getDocFromServer, serverTimestamp, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { kv } from '../lib/storage.js';
import type { PushClient } from './pushClient.js';

export type NotificationState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';
export interface Owner { familyId: string; uid: string }

const DEVICE_KEY = 'mk.notify.device';
/** holds the uid that turned it on: another parent on this phone is still "off" */
const ON_KEY = 'mk.notify.on';
/** a turn-off still has to stop this phone receiving. One per phone, not per
 *  parent like ON_KEY: the browser has one subscription for the whole app */
const DROP_KEY = 'mk.notify.drop';
const DISMISSED_KEY = 'mk.notify.dismissed';

/**
 * The pending turn-off's mark. Storage first, so every tab sees the same one;
 * memory only once storage refused, so such a phone can still turn off.
 */
let memoryMark: string | null = null;
let storageRefused = false;
function readMark(): string | null {
  if (storageRefused) return memoryMark;
  try { return kv().getItem(DROP_KEY); } catch { return memoryMark; }
}
function writeMark(mark: string | null): void {
  memoryMark = mark;
  try {
    if (mark === null) kv().removeItem(DROP_KEY);
    else kv().setItem(DROP_KEY, mark);
    storageRefused = false;
  } catch {
    storageRefused = true;
  }
}
/** a generation stamp, not a secret: older phones lack randomUUID */
const newMark = (): string => (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const isOn = (uid: string): boolean => kv().getItem(ON_KEY) === uid;

function deviceId(): string {
  const existing = kv().getItem(DEVICE_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  kv().setItem(DEVICE_KEY, id);
  return id;
}

const deviceRef = (db: Firestore, { familyId, uid }: Owner) =>
  doc(db, `families/${familyId}/members/${uid}/devices/${deviceId()}`);

export async function notificationState(push: PushClient, uid: string): Promise<NotificationState> {
  if (!push.configured()) return 'unsupported';
  // before `supported`: an iPhone's browser tab has no push API at all, and
  // "not supported" would hide that installing the app fixes it
  if (push.needsInstall()) return 'needs-install';
  if (!(await push.supported())) return 'unsupported';
  const permission = push.permission();
  if (permission === 'denied') return 'blocked';
  return permission === 'granted' && isOn(uid) ? 'on' : 'off';
}

async function save(db: Firestore, owner: Owner, token: string): Promise<void> {
  const ref = deviceRef(db, owner);
  // read first: the rules fix createdAt at creation, and refuse updating a
  // document that is not there (the server may have dropped this phone)
  if ((await getDocFromServer(ref)).exists()) {
    await updateDoc(ref, { token, updatedAt: serverTimestamp() });
  } else {
    await setDoc(ref, { token, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
}

async function remove(db: Firestore, owner: Owner): Promise<void> {
  const ref = deviceRef(db, owner);
  // Offline, a delete waits for the network and never settles; this read
  // fails first. It must stay a SERVER read, before any write: a delete queued
  // offline would replay after a sign-out, with nobody allowed to make it.
  if ((await getDocFromServer(ref)).exists()) await deleteDoc(ref);
}

/**
 * No step here is sure to end, or to fail.
 * ask: Samsung Internet's installed app never shows the question nor answers
 *   (v31, seen on a real phone with notifications allowed in Android).
 * register: it goes through Google Play Services; registering took 10
 *   seconds on a healthy Android.
 * leave: a parent signing out is waiting, maybe with no internet.
 */
export const LIMITS = { askMs: 30_000, registerMs: 60_000, saveMs: 20_000, leaveMs: 5_000 };

/** The step that never finished. `code` is shown, so a parent can tell us which. */
export class NotificationsTimeoutError extends Error {
  constructor(readonly code: 'permission-timeout' | 'phone-timeout' | 'save-timeout') { super(code); }
}

function within<T>(work: Promise<T>, ms: number, code: NotificationsTimeoutError['code']): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NotificationsTimeoutError(code)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** Call it straight from the tap: asking must come before any wait. */
export async function turnOn(
  db: Firestore, push: PushClient, owner: Owner, limits = LIMITS,
): Promise<NotificationState> {
  // a parent who answers later than this just taps again: it is remembered
  const answer = await within(push.requestPermission(), limits.askMs, 'permission-timeout');
  if (answer !== 'granted') return notificationState(push, owner.uid);
  // A turn-off already unsubscribing cannot be stopped: let it finish, or it
  // would take away the subscription the new token rides on. One left undone
  // is finished first: reusing that subscription would bring back the token
  // of the parent who left, with their record maybe still on the server.
  if (stopping) await within(stopping, limits.leaveMs, 'phone-timeout').catch(() => undefined);
  const pending = readMark();
  if (pending !== null) await within(disconnect(push, pending), limits.leaveMs, 'phone-timeout').catch(() => undefined);
  if (running > 0 || readMark() !== null) throw new NotificationsTimeoutError('phone-timeout');
  const token = await within(push.getToken(), limits.registerMs, 'phone-timeout');
  // marked on when the save lands, even after the limit: from then on the
  // server does notify this phone
  const saved = save(db, owner, token).then(() => kv().setItem(ON_KEY, owner.uid));
  await within(saved, limits.saveMs, 'save-timeout');
  return notificationState(push, owner.uid);
}

/**
 * Turns this phone off: by hand, or because the parent is leaving it. The
 * phone stops receiving first, which needs no internet; the record is only
 * tidied up, and if it stays, the server drops it when the next push bounces.
 * Never throws, and waits a few seconds at most.
 */
export async function turnOff(
  db: Firestore, push: PushClient, owner: Owner, limits = LIMITS,
): Promise<void> {
  // offline, remove() fails at its server read before any delete is queued,
  // so nothing is left to replay after the sign-out
  // a fresh mark each time: work from an older turn-off that answers late
  // must neither stop a phone turned on since, nor clear this one's mark
  const mark = newMark();
  writeMark(mark);
  try { kv().removeItem(ON_KEY); } catch { /* it reads as off only if this works */ }
  const [phone, record] = await Promise.allSettled([
    within(disconnect(push, mark), limits.leaveMs, 'phone-timeout'),
    within(remove(db, owner), limits.leaveMs, 'save-timeout'),
  ]);
  // the phone failing is retried. The record failing is routine offline, and
  // the server drops it at the next bounce; a refusal is still worth seeing
  if (phone.status === 'rejected') console.warn('this phone did not stop receiving yet; it will try again');
  if (record.status === 'rejected') console.warn('the phone record stays for now', (record.reason as { code?: string })?.code);
}

/** The phone's part in flight, if any: turning on waits for it (a few seconds at most). */
let stopping: Promise<void> | null = null;
/** how many are still running: one stuck past the wait may yet unsubscribe */
let running = 0;

/** The phone's part. Its mark is cleared only if it is still the current one. */
function disconnect(push: PushClient, mark: string): Promise<void> {
  const wanted = () => readMark() === mark;
  const run = (async () => {
    running += 1;
    try {
      await push.disconnect(wanted);
      if (wanted()) writeMark(null);
    } finally {
      running -= 1;
    }
  })();
  const mine: Promise<void> = run.catch(() => undefined).finally(() => { if (stopping === mine) stopping = null; });
  stopping = mine;
  return run;
}

/** test seam: a phone that never answers would hold the next test's turn-on */
export function forgetStoppingForTests(): void { stopping = null; running = 0; memoryMark = null; storageRefused = false; }

/**
 * Signing out: this phone must stop getting this parent's pushes (on a kid's
 * phone they would land with the kid), also without internet.
 */
export async function forgetPhoneOnSignOut(
  db: Firestore, push: PushClient, owner: Owner, limits = LIMITS,
): Promise<void> {
  try {
    if (!isOn(owner.uid)) return;
    await turnOff(db, push, owner, limits);
  } catch {
    // nothing here may keep a parent from signing out
    console.warn('could not turn notifications off at sign-out');
  }
}

/**
 * Finishes what a turn-off could not. Needs nobody signed in. Never throws:
 * the next start, a return to the app or the internet coming back tries again.
 */
export async function finishForgetting(push: PushClient, limits = LIMITS): Promise<void> {
  // start, online and focus can come together: let one that is running end,
  // and try again only if it is stuck
  if (stopping) await within(stopping, limits.leaveMs, 'phone-timeout').catch(() => undefined);
  if (running > 0) return; // still stuck: one try at a time
  const mark = readMark();
  if (mark === null) return;
  await disconnect(push, mark).catch(() => undefined);
}

/**
 * Keeps this phone reachable: tokens change, and only an open app learns the
 * new one. Runs unasked, so it never throws; the next start tries again.
 */
export async function refresh(db: Firestore, push: PushClient, owner: Owner): Promise<void> {
  if (!push.configured() || !isOn(owner.uid)) return;
  try {
    if (!(await push.supported())) return;
    if (push.permission() !== 'granted') {
      await remove(db, owner);
      kv().removeItem(ON_KEY);
      return;
    }
    const token = await push.getToken();
    if (!isOn(owner.uid)) return; // turned off while waiting
    await save(db, owner, token);
  } catch {
    console.warn('could not refresh notifications on this phone');
  }
}

export const promptDismissed = (): boolean => kv().getItem(DISMISSED_KEY) === '1';
export const dismissPrompt = (): void => kv().setItem(DISMISSED_KEY, '1');
