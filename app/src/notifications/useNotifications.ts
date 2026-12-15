import { useCallback, useEffect, useState } from 'react';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useSession } from '../session/SessionContext.js';
import { notificationState, refresh, turnOff, turnOn, type NotificationState } from './notifications.js';
import type { PushClient } from './pushClient.js';

/** This phone's notifications, for a screen. `state` is null until known. */
export function useNotifications(push: PushClient, { renew = false } = {}) {
  const { db } = useFirebase();
  const { user, familyId } = useSession();
  const uid = user?.uid;
  const [state, setState] = useState<NotificationState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!uid || !familyId) return;
    let live = true;
    const show = async () => { const s = await notificationState(push, uid); if (live) setState(s); };
    void (async () => {
      await show();
      if (!renew) return;
      await refresh(db, push, { familyId, uid });
      await show(); // a permission taken away turns it off
    })();
    // back from the phone's settings, where permission may have changed
    const onReturn = () => { if (document.visibilityState === 'visible') void show(); };
    document.addEventListener('visibilitychange', onReturn);
    return () => { live = false; document.removeEventListener('visibilitychange', onReturn); };
  }, [db, push, familyId, uid, renew]);

  const enable = useCallback(async () => {
    if (!uid || !familyId) return;
    setFailed(false);
    try {
      // first, with no wait before it: the phone must see this as the tap
      setState(await turnOn(db, push, { familyId, uid }));
    } catch (e) {
      // the screen blames the internet, the usual cause; a wrong key or an API
      // that is off in our project fails here too, and only this says so
      console.warn('could not turn on notifications', (e as { code?: string } | null)?.code ?? 'unknown');
      setFailed(true);
    }
  }, [db, push, familyId, uid]);

  const disable = useCallback(async () => {
    if (!uid || !familyId) return;
    setFailed(false);
    try {
      await turnOff(db, push, { familyId, uid });
      setState(await notificationState(push, uid));
    } catch {
      setFailed(true);
    }
  }, [db, push, familyId, uid]);

  return { state, failed, enable, disable };
}

/** On every app start: a phone's token changes, and only the open app can tell. */
export function useNotificationRenewal(push: PushClient): void {
  const { db } = useFirebase();
  const { user, familyId } = useSession();
  const uid = user?.uid;
  useEffect(() => {
    if (uid && familyId) void refresh(db, push, { familyId, uid });
  }, [db, push, familyId, uid]);
}
