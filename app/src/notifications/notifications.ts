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
/** a sign-out still has to stop this phone receiving */
const DROP_KEY = 'mk.notify.drop';
const DISMISSED_KEY = 'mk.notify.dismissed';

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
  // offline, a delete waits for the network and never settles; this read fails
  if ((await getDocFromServer(ref)).exists()) await deleteDoc(ref);
}

/**
 * No step here is sure to end, or to fail.
 * ask: Samsung Internet's installed app never shows the question nor answers
 *   (v31, seen on a real phone with notifications allowed in Android).
 * register, drop: they go through Google Play Services; registering took 10
 *   seconds on a healthy Android.
 * leave: a parent signing out is waiting, maybe with no internet.
 */
export const LIMITS = { askMs: 30_000, registerMs: 60_000, saveMs: 20_000, dropMs: 10_000, leaveMs: 5_000 };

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
  kv().removeItem(DROP_KEY); // wanted again: a late clean-up must not undo this
  const token = await within(push.getToken(), limits.registerMs, 'phone-timeout');
  // marked on when the save lands, even after the limit: from then on the
  // server does notify this phone
  const saved = save(db, owner, token).then(() => kv().setItem(ON_KEY, owner.uid));
  await within(saved, limits.saveMs, 'save-timeout');
  return notificationState(push, owner.uid);
}

export async function turnOff(
  db: Firestore, push: PushClient, owner: Owner, limits = LIMITS,
): Promise<void> {
  // the record first: it is what makes the server send
  await remove(db, owner);
  kv().removeItem(ON_KEY);
  await within(push.deleteToken(), limits.dropMs, 'phone-timeout').catch(() => undefined);
}

/** The phone's part of forgetting; done once it works, however late. */
async function disconnect(push: PushClient): Promise<void> {
  await push.disconnect();
  kv().removeItem(DROP_KEY);
}

/**
 * Signing out: this phone must stop getting this parent's pushes (on a kid's
 * phone they would land with the kid), also without internet. So the phone
 * stops receiving first, which needs no server; the record is only tidied up,
 * and if it stays, the server drops it when the next push bounces. Never
 * throws, and waits a few seconds at most.
 */
export async function forgetPhoneOnSignOut(
  db: Firestore, push: PushClient, owner: Owner, limits = LIMITS,
): Promise<void> {
  if (!isOn(owner.uid)) return;
  kv().setItem(DROP_KEY, '1'); // until the phone has done it: see finishForgetting
  kv().removeItem(ON_KEY);
  const parts = await Promise.allSettled([
    within(disconnect(push), limits.leaveMs, 'phone-timeout'),
    within(remove(db, owner), limits.leaveMs, 'save-timeout'),
  ]);
  if (parts.some((p) => p.status === 'rejected')) {
    console.warn('this phone was not fully removed from notifications at sign-out');
  }
}

/**
 * Finishes what a sign-out could not. Needs nobody signed in. Never throws:
 * the next start, or the internet coming back, tries again.
 */
export async function finishForgetting(push: PushClient): Promise<void> {
  if (kv().getItem(DROP_KEY) === null) return;
  await disconnect(push).catch(() => undefined);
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
