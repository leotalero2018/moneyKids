import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  collection, deleteDoc, doc, disableNetwork, enableNetwork, getDocsFromServer, waitForPendingWrites, writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { kv } from '../lib/storage.js';
import { clearFirestoreData, signInTestParent } from '../test/emulator.js';
import { fakePush } from '../test/fakePush.js';
import {
  LIMITS, dismissPrompt, finishForgetting, forgetPhoneOnSignOut, forgetStoppingForTests, notificationState, promptDismissed, refresh, turnOff, turnOn,
  type Owner,
} from './notifications.js';

const familyId = 'famN';
let owner: Owner;
const phones = async () => (await getDocsFromServer(
  collection(db, `families/${familyId}/members/${owner.uid}/devices`))).docs;

beforeEach(async () => {
  for (const key of ['device', 'on', 'dismissed', 'drop']) kv().removeItem(`mk.notify.${key}`);
  forgetStoppingForTests();
  await clearFirestoreData();
  await signInTestParent('notifyparent');
  const uid = auth.currentUser!.uid;
  owner = { familyId, uid };
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  await batch.commit();
});

describe('notificationState', () => {
  it.each([
    ['unsupported', { configured: false, needsInstall: true }],
    ['needs-install', { needsInstall: true, supported: false }],
    ['unsupported', { supported: false }],
    ['blocked', { permission: 'denied' }],
    ['off', { permission: 'granted' }],
    ['off', {}],
  ] as const)('%s for %o', async (state, phone) => {
    expect(await notificationState(fakePush(phone).push, owner.uid)).toBe(state);
  });

  it('is on only for the parent who turned it on', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    expect(await notificationState(push, owner.uid)).toBe('on');
    expect(await notificationState(push, 'another-parent')).toBe('off');
  });
});

describe('turnOn', () => {
  it('registers this phone', async () => {
    const { push } = fakePush();
    expect(await turnOn(db, push, owner)).toBe('on');
    const docs = await phones();
    expect(docs.map((d) => d.get('token'))).toEqual(['tok1']);
    expect(docs[0]!.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });

  it('asks before anything else: Safari forgets the tap after a wait', async () => {
    const { push } = fakePush();
    const done = turnOn(db, push, owner);
    expect(push.requestPermission).toHaveBeenCalledOnce();
    await done;
  });

  it.each([['denied', 'blocked'], ['default', 'off']] as const)('a %s answer registers nothing', async (answer, state) => {
    const { push } = fakePush({ answer });
    expect(await turnOn(db, push, owner)).toBe(state);
    expect(push.getToken).not.toHaveBeenCalled();
    expect(await phones()).toHaveLength(0);
  });

  it('gives up when the browser never asks: Samsung Internet\'s installed app does this', async () => {
    const { push } = fakePush();
    push.requestPermission.mockReturnValueOnce(new Promise(() => {}));
    await expect(turnOn(db, push, owner, { ...LIMITS, askMs: 50 }))
      .rejects.toMatchObject({ code: 'permission-timeout' });
    expect(push.getToken).not.toHaveBeenCalled();
    expect(await turnOn(db, push, owner)).toBe('on');
  });

  it('gives up, saying which step, when the phone never answers', async () => {
    const { push } = fakePush();
    push.getToken.mockReturnValueOnce(new Promise(() => {}));
    await expect(turnOn(db, push, owner, { ...LIMITS, registerMs: 50 }))
      .rejects.toMatchObject({ code: 'phone-timeout' });
    expect(await notificationState(push, owner.uid)).toBe('off');
    expect(await phones()).toHaveLength(0);
    expect(await turnOn(db, push, owner)).toBe('on'); // and trying again works
  });

  it('gives up when saving never finishes', async () => {
    const { push } = fakePush();
    // no wait at all: the server cannot answer before the next turn of the loop
    await expect(turnOn(db, push, owner, { ...LIMITS, saveMs: 0 }))
      .rejects.toMatchObject({ code: 'save-timeout' });
    expect(await notificationState(push, owner.uid)).toBe('off');
    // that save still lands, and then this phone is told: it must say so, or
    // the parent gets notifications with no way to turn them off
    await vi.waitFor(async () => expect(await notificationState(push, owner.uid)).toBe('on'), { timeout: 10_000 });
    expect(await phones()).toHaveLength(1);
    expect(await turnOn(db, push, owner)).toBe('on');
    expect(await phones()).toHaveLength(1);
  });

  it('stays off when the phone gives no token', async () => {
    const { push } = fakePush();
    push.getToken.mockRejectedValueOnce(new Error('offline'));
    await expect(turnOn(db, push, owner)).rejects.toThrow('offline');
    expect(await notificationState(push, owner.uid)).toBe('off');
  });

  it('on, off and on again is still one phone', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    const id = (await phones())[0]!.id;
    await turnOff(db, push, owner);
    await turnOn(db, push, owner);
    expect((await phones()).map((d) => d.id)).toEqual([id]);
  });
});

describe('refresh', () => {
  it('replaces a changed token in place', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    const before = (await phones())[0]!;
    phone.token = 'tok2';
    await refresh(db, push, owner);
    const docs = await phones();
    expect(docs.map((d) => [d.id, d.get('token')])).toEqual([[before.id, 'tok2']]);
    expect(docs[0]!.get('createdAt')).toEqual(before.get('createdAt'));
  });

  it('registers again a phone the server dropped', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    await deleteDoc((await phones())[0]!.ref);
    await refresh(db, push, owner);
    expect(await phones()).toHaveLength(1);
  });

  it('does nothing when off', async () => {
    const { push } = fakePush({ permission: 'granted' });
    await refresh(db, push, owner);
    expect(push.getToken).not.toHaveBeenCalled();
  });

  it('removes the phone once its permission was taken away', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    phone.permission = 'denied';
    await refresh(db, push, owner);
    expect(await phones()).toHaveLength(0);
    expect(await notificationState(push, owner.uid)).toBe('blocked');
  });

  it('never fails the app, and stays on to try next time', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.getToken.mockRejectedValueOnce(new Error('offline'));
    await expect(refresh(db, push, owner)).resolves.toBeUndefined();
    expect(await notificationState(push, owner.uid)).toBe('on');
  });

  it('does not bring back a phone turned off meanwhile', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    let release!: (token: string) => void;
    push.getToken.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const refreshing = refresh(db, push, owner);
    await turnOff(db, push, owner);
    release('late');
    await refreshing;
    expect(await phones()).toHaveLength(0);
  });
});

describe('turnOff', () => {
  it('stops the phone receiving and removes its record', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    await turnOff(db, push, owner);
    expect(await phones()).toHaveLength(0);
    expect(phone.subscribed).toBe(false);
    expect(await notificationState(push, owner.uid)).toBe('off');
  });

  it('does not wait forever for the phone', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockReturnValueOnce(new Promise(() => {}));
    await turnOff(db, push, owner, { ...LIMITS, leaveMs: 50 });
    expect(await notificationState(push, owner.uid)).toBe('off');
  });

  it('without internet the phone still stops receiving, quickly', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    await disableNetwork(db);
    const started = Date.now();
    try {
      await turnOff(db, push, owner);
    } finally {
      await enableNetwork(db);
    }
    expect(phone.subscribed).toBe(false);
    expect(await notificationState(push, owner.uid)).toBe('off');
    expect(Date.now() - started).toBeLessThan(LIMITS.leaveMs + 1000);
  }, 15_000);

  it('is off even if the phone could not stop yet (it tries again later)', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValueOnce(new Error('not now'));
    await turnOff(db, push, owner);
    expect(await notificationState(push, owner.uid)).toBe('off');
  });
});

describe('turnOff, what it leaves behind', () => {
  it('offline it queues nothing to send later, when nobody may be signed in', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    await disableNetwork(db);
    try {
      await turnOff(db, push, owner);
    } finally {
      await enableNetwork(db);
    }
    await waitForPendingWrites(db);
    // still there: no delete was waiting in the queue to replay
    expect(await phones()).toHaveLength(1);
  }, 15_000);

  it('a phone whose storage refuses writes can still sign out', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    const store = kv();
    const setItem = vi.spyOn(store, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    try {
      await expect(forgetPhoneOnSignOut(db, push, owner)).resolves.toBeUndefined();
    } finally {
      setItem.mockRestore();
    }
  });
});

describe('the inbox card', () => {
  it('stays dismissed', () => {
    expect(promptDismissed()).toBe(false);
    dismissPrompt();
    expect(promptDismissed()).toBe(true);
  });
});

describe('forgetPhoneOnSignOut', () => {
  it('stops this phone getting the parent\'s notifications', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    expect(await phones()).toHaveLength(1);
    await forgetPhoneOnSignOut(db, push, owner);
    expect(await phones()).toHaveLength(0);
    expect(await notificationState(push, owner.uid)).toBe('off');
  });

  it('leaves alone a phone that was never on', async () => {
    const { push } = fakePush();
    await forgetPhoneOnSignOut(db, push, owner);
    expect(push.disconnect).not.toHaveBeenCalled();
  });

  it('without internet: the phone itself stops receiving, and it does not take long', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    await disableNetwork(db);
    const started = Date.now();
    try {
      await forgetPhoneOnSignOut(db, push, owner);
    } finally {
      await enableNetwork(db);
    }
    expect(phone.subscribed).toBe(false);
    expect(await notificationState(push, owner.uid)).toBe('off');
    expect(Date.now() - started).toBeLessThan(LIMITS.leaveMs + 1000);
    // done: nothing is left for later
    await finishForgetting(push);
    expect(push.disconnect).toHaveBeenCalledOnce();
  }, 15_000);

  it('a server that never answers does not hold the sign-out', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    await forgetPhoneOnSignOut(db, push, owner, { ...LIMITS, leaveMs: 0 });
    await vi.waitFor(() => expect(phone.subscribed).toBe(false));
  });

  it.each([
    ['fails', () => Promise.reject(new Error('not now'))],
    ['never answers', () => new Promise<void>(() => {})],
  ])('when the phone %s, it is tried again until it works', async (_name, answer) => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockImplementationOnce(answer);
    await forgetPhoneOnSignOut(db, push, owner, { ...LIMITS, leaveMs: 300 });
    expect(phone.subscribed).toBe(true);
    forgetStoppingForTests(); // the next start: one stuck in this run is not piled on
    push.disconnect.mockRejectedValueOnce(new Error('not yet'));
    await finishForgetting(push, { ...LIMITS, leaveMs: 300 });
    expect(phone.subscribed).toBe(true);
    await finishForgetting(push, { ...LIMITS, leaveMs: 300 });
    expect(phone.subscribed).toBe(false);
    push.disconnect.mockClear();
    await finishForgetting(push, { ...LIMITS, leaveMs: 300 });
    expect(push.disconnect).not.toHaveBeenCalled();
  });

  it('while a turn-off is stuck, turning on says so; once it ends, turning on stays on', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    let release!: () => void;
    push.disconnect.mockImplementationOnce((stillWanted) => new Promise<void>((r) => {
      release = () => { if (stillWanted()) phone.subscribed = false; r(); };
    }));
    await forgetPhoneOnSignOut(db, push, owner, { ...LIMITS, leaveMs: 50 });
    await expect(turnOn(db, push, owner, { ...LIMITS, leaveMs: 50 })).rejects.toMatchObject({ code: 'phone-timeout' });
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(await turnOn(db, push, owner)).toBe('on');
    expect(phone.subscribed).toBe(true);
    await finishForgetting(push);
    expect(phone.subscribed).toBe(true);
  });

  it('turning on waits for a turn-off still finishing, so the new one stays', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    let release!: () => void;
    // a real browser checks first and then unsubscribes: it cannot look again
    push.disconnect.mockImplementationOnce(() => new Promise<void>((r) => {
      release = () => { phone.subscribed = false; r(); };
    }));
    await forgetPhoneOnSignOut(db, push, owner, { ...LIMITS, leaveMs: 50 });
    push.getToken.mockClear();
    const on = turnOn(db, push, owner);
    await new Promise((r) => setTimeout(r, 50));
    expect(push.getToken).not.toHaveBeenCalled();
    release();
    expect(await on).toBe('on');
    expect(phone.subscribed).toBe(true);
  });

  it('turning on first finishes a turn-off left undone, so the old subscription is gone', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValueOnce(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    expect(phone.subscribed).toBe(true);
    const order: string[] = [];
    push.disconnect.mockImplementationOnce(async () => { order.push('stop'); phone.subscribed = false; });
    push.getToken.mockImplementationOnce(async () => { order.push('token'); phone.subscribed = true; return 'tok2'; });
    expect(await turnOn(db, push, owner)).toBe('on');
    expect(order).toEqual(['stop', 'token']);
  });

  it('when the phone still cannot let go, turning on says so instead of keeping the old one', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValue(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    push.getToken.mockClear();
    await expect(turnOn(db, push, owner)).rejects.toMatchObject({ code: 'phone-timeout' });
    expect(push.getToken).not.toHaveBeenCalled();
    expect(await notificationState(push, owner.uid)).toBe('off');
    push.disconnect.mockReset();
  });

  it('turning notifications on again cancels what was left to do', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValueOnce(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    await turnOn(db, push, owner);
    await finishForgetting(push);
    expect(phone.subscribed).toBe(true);
  });
});

describe('the pending turn-off mark', () => {
  it('a new start reads what storage kept', async () => {
    const { push, phone } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValueOnce(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    expect(kv().getItem('mk.notify.drop')).not.toBeNull();
    forgetStoppingForTests(); // as after a reload: memory is empty
    await finishForgetting(push);
    expect(phone.subscribed).toBe(false);
    expect(kv().getItem('mk.notify.drop')).toBeNull();
  });
});

describe('the pending turn-off mark, more', () => {
  it('another tab clearing it is seen here', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValueOnce(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    kv().removeItem('mk.notify.drop'); // the other tab finished it
    push.getToken.mockClear();
    expect(await turnOn(db, push, owner)).toBe('on');
    expect(push.disconnect).toHaveBeenCalledOnce(); // nothing left to do here
  });

  it('a stuck one is not piled on by every return to the app', async () => {
    const { push } = fakePush();
    await turnOn(db, push, owner);
    push.disconnect.mockImplementation(() => new Promise<void>(() => {}));
    const fast = { ...LIMITS, leaveMs: 20 };
    await forgetPhoneOnSignOut(db, push, owner, fast);
    await finishForgetting(push, fast);
    await finishForgetting(push, fast);
    expect(push.disconnect).toHaveBeenCalledOnce();
    push.disconnect.mockReset();
  });
});
