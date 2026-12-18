import { useCallback, useEffect, useState } from 'react';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useSession } from '../session/SessionContext.js';
import { finishForgetting, notificationState, refresh, turnOff, turnOn, type NotificationState } from './notifications.js';
import type { PushClient } from './pushClient.js';

const codeOf = (e: unknown): string => String((e as { code?: unknown } | null)?.code || 'unknown');

/** This phone's notifications, for a screen. `state` is null until known. */
export function useNotifications(push: PushClient, { renew = false } = {}) {
  const { db } = useFirebase();
  const { user, familyId } = useSession();
  const uid = user?.uid;
  const [state, setState] = useState<NotificationState | null>(null);
  /** the code of the last failure, to show */
  const [failure, setFailure] = useState<string | null>(null);
  const [turningOn, setTurningOn] = useState(false);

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
    setFailure(null);
    setTurningOn(true);
    try {
      // first, with no wait before it: the phone must see this as the tap
      setState(await turnOn(db, push, { familyId, uid }));
    } catch (e) {
      // the screen blames the internet, the usual cause; a wrong key or an API
      // that is off in our project fails here too, and only the code says so
      console.warn('could not turn on notifications', codeOf(e));
      setFailure(codeOf(e));
    } finally {
      setTurningOn(false);
    }
  }, [db, push, familyId, uid]);

  const disable = useCallback(async () => {
    if (!uid || !familyId) return;
    setFailure(null);
    try {
      await turnOff(db, push, { familyId, uid });
      setState(await notificationState(push, uid));
    } catch (e) {
      setFailure(codeOf(e));
    }
  }, [db, push, familyId, uid]);

  return { state, failure, turningOn, enable, disable };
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

/** For the whole app, kids' screens too: the adult it is about has already left. */
export function useFinishForgetting(push: PushClient): void {
  useEffect(() => {
    const finish = () => { void finishForgetting(push); };
    const back = () => { if (document.visibilityState === 'visible') finish(); };
    finish();
    window.addEventListener('online', finish);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('online', finish);
      document.removeEventListener('visibilitychange', back);
    };
  }, [push]);
}
