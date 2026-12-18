import { describe, it, expect, afterEach, vi } from 'vitest';
import { webPush } from './pushClient.js';

function registration(subscribed: boolean) {
  let sub: { unsubscribe: () => Promise<boolean> } | null = null;
  if (subscribed) sub = { unsubscribe: vi.fn(async () => { sub = null; return true; }) };
  const reg = { pushManager: { getSubscription: vi.fn(async () => sub) } };
  return { reg, isSubscribed: () => sub !== null };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('webPush.disconnect', () => {
  it('stops every worker this app has that receives, not only the page\'s own', async () => {
    const page = registration(false);
    const other = registration(true);
    vi.stubGlobal('navigator', {
      ...navigator,
      serviceWorker: {
        getRegistration: vi.fn(async () => page.reg),
        getRegistrations: vi.fn(async () => [page.reg, other.reg]),
      },
    });
    await webPush.disconnect(() => true);
    expect(other.isSubscribed()).toBe(false);
  });

  it('one worker failing does not stop the others letting go, and it still says it failed', async () => {
    const stuck = registration(true);
    (stuck.reg.pushManager.getSubscription as unknown as () => Promise<unknown>) = async () => ({ unsubscribe: async () => false });
    const other = registration(true);
    vi.stubGlobal('navigator', {
      ...navigator,
      serviceWorker: { getRegistration: async () => stuck.reg, getRegistrations: async () => [stuck.reg, other.reg] },
    });
    await expect(webPush.disconnect(() => true)).rejects.toThrow();
    expect(other.isSubscribed()).toBe(false);
  });

  it('touches nothing once it is no longer wanted', async () => {
    const one = registration(true);
    vi.stubGlobal('navigator', {
      ...navigator,
      serviceWorker: { getRegistration: async () => one.reg, getRegistrations: async () => [one.reg] },
    });
    await webPush.disconnect(() => false);
    expect(one.isSubscribed()).toBe(true);
  });
});
