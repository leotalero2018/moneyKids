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
    void (async () => {
      const show = async () => { const s = await notificationState(push, uid); if (live) setState(s); };
      await show();
      if (!renew) return;
      await refresh(db, push, { familyId, uid });
      await show(); // a permission taken away turns it off
    })();
    return () => { live = false; };
  }, [db, push, familyId, uid, renew]);

  const enable = useCallback(async () => {
    if (!uid || !familyId) return;
    setFailed(false);
    try {
      // first, with no wait before it: the phone must see this as the tap
      setState(await turnOn(db, push, { familyId, uid }));
    } catch {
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
