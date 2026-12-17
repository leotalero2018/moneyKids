import { vi } from 'vitest';
import type { PushClient } from '../notifications/pushClient.js';

/** A phone for tests: settings can change mid-test, like a real one's. */
export function fakePush(over: {
  configured?: boolean; supported?: boolean; needsInstall?: boolean;
  permission?: NotificationPermission; answer?: NotificationPermission; token?: string;
} = {}) {
  const phone = {
    configured: true, supported: true, needsInstall: false,
    permission: 'default' as NotificationPermission, answer: 'granted' as NotificationPermission,
    token: 'tok1', ...over,
    /** whether the browser still receives pushes */
    subscribed: false,
  };
  const push = {
    configured: vi.fn(() => phone.configured),
    supported: vi.fn(async () => phone.supported),
    needsInstall: vi.fn(() => phone.needsInstall),
    permission: vi.fn(() => phone.permission),
    requestPermission: vi.fn(async () => { phone.permission = phone.answer; return phone.answer; }),
    getToken: vi.fn(async () => { phone.subscribed = true; return phone.token; }),
    deleteToken: vi.fn(async () => { phone.subscribed = false; }),
    disconnect: vi.fn(async () => { phone.subscribed = false; }),
  } satisfies PushClient;
  return { phone, push };
}
