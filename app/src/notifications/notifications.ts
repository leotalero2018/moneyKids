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

/** Call it straight from the tap: asking must come before any wait. */
export async function turnOn(db: Firestore, push: PushClient, owner: Owner): Promise<NotificationState> {
  if ((await push.requestPermission()) !== 'granted') return notificationState(push, owner.uid);
  await save(db, owner, await push.getToken());
  kv().setItem(ON_KEY, owner.uid);
  return notificationState(push, owner.uid);
}

export async function turnOff(db: Firestore, push: PushClient, owner: Owner): Promise<void> {
  // the record first: it is what makes the server send
  await remove(db, owner);
  kv().removeItem(ON_KEY);
  await push.deleteToken().catch(() => undefined);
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
