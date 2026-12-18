import { parentFb } from '../firebase.js';

/** Everything this phone's browser must do for push. The one file that touches those APIs. */
export interface PushClient {
  /** the production build carries the push keys; dev, tests and e2e do not */
  configured(): boolean;
  supported(): Promise<boolean>;
  /** an iPhone or iPad gets push only in the app opened from the home screen */
  needsInstall(): boolean;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  getToken(): Promise<string>;
  /**
   * Stops receiving without asking any server (Firebase's deleteToken fails
   * offline). Does nothing once `stillWanted` says no: it may answer late.
   */
  disconnect(stillWanted: () => boolean): Promise<void>;
}

const vapidKey = import.meta.env.VITE_FB_VAPID_KEY as string | undefined;
const WORKER_WAIT_MS = 10_000;

// loaded on demand: most opens of the app, and every kid's, never need it
async function messaging() {
  const sdk = await import('firebase/messaging');
  return { sdk, instance: sdk.getMessaging(parentFb.app) };
}

/** `ready` never settles when no worker was registered, so it is bounded. */
function worker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('the service worker is not ready')), WORKER_WAIT_MS);
    }),
  ]);
}

export const webPush: PushClient = {
  configured: () => Boolean(
    vapidKey && import.meta.env.VITE_FB_APP_ID && import.meta.env.VITE_FB_MESSAGING_SENDER_ID,
  ),
  supported: async () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  needsInstall: () => {
    // an iPad calls itself a Mac; no Mac has a touch screen
    const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent)
      || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const installed = (navigator as { standalone?: boolean }).standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
    return isIos && !installed;
  },
  permission: () => Notification.permission,
  requestPermission: () => Notification.requestPermission(),
  getToken: async () => {
    const { sdk, instance } = await messaging();
    // our own worker, so Firebase does not register a second one. No
    // onMessage here: push-sw.js already shows it while the app is open
    const token = await sdk.getToken(instance, { vapidKey, serviceWorkerRegistration: await worker() });
    if (!token) throw new Error('no push token');
    return token;
  },
  disconnect: async (stillWanted) => {
    if (!('serviceWorker' in navigator)) return;
    // every worker of this app, not just the page's: whichever one holds the
    // subscription must let go. Not `ready`, which never settles with none
    let stuck = 0;
    for (const registration of await navigator.serviceWorker.getRegistrations()) {
      try {
        const manager = registration.pushManager;
        const subscription = await manager?.getSubscription();
        if (!subscription) continue;
        if (!stillWanted()) return;
        const done = await subscription.unsubscribe();
        if (stillWanted() && (!done || await manager.getSubscription())) stuck += 1;
      } catch {
        stuck += 1; // the others must still let go
      }
    }
    if (stuck > 0) throw new Error('still subscribed');
  },
};
