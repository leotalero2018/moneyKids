import { describe, it, expect, vi } from 'vitest';
import source from '../../public/push-sw.js?raw';

type Listener = (event: Record<string, unknown>) => void;
interface FakeWindow {
  url: string; focused: boolean;
  focus: () => Promise<void>; navigate: (url: string) => Promise<FakeWindow | null>;
}

/** Runs the real worker script with a fake worker scope around it. */
function worker(windows: FakeWindow[] = []) {
  const listeners: Record<string, Listener> = {};
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => null);
  const self = {
    addEventListener: (type: string, fn: Listener) => { listeners[type] = fn; },
    registration: { showNotification },
    clients: { matchAll: vi.fn(async () => windows), openWindow },
  };
  new Function('self', source)(self);
  const fire = async (type: string, event: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    listeners[type]!({ ...event, waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
    expect(waits).toHaveLength(1); // the phone may stop a worker that does not wait
    await Promise.all(waits);
  };
  return {
    showNotification, openWindow,
    push: (data: unknown) => fire('push', { data }),
    tap: async (invoiceId: unknown, requestId?: unknown) => {
      const close = vi.fn();
      await fire('notificationclick', { notification: { close, data: { invoiceId, requestId } } });
      return close;
    },
  };
}

/**
 * Like a real browser: navigating loads a new page, which is a NEW client, and
 * the old one can no longer be focused.
 */
function openApp(navigate?: FakeWindow['navigate']) {
  let gone = false;
  const after: FakeWindow = {
    url: 'https://app.test/invoice/inv1', focused: false,
    focus: vi.fn(async () => undefined), navigate: vi.fn(async () => null),
  };
  const win: FakeWindow = {
    url: 'https://app.test/kid', focused: false,
    focus: vi.fn(async () => { if (gone) throw new TypeError('the client is gone'); }),
    navigate: vi.fn(navigate ?? (async () => { gone = true; return after; })),
  };
  return { win, after };
}

const json = (value: unknown) => ({ json: () => value });
const message = { title: 'Mia te envió una factura', body: 'Lee un libro · $ 5.000', invoiceId: 'inv1', tag: 'inv1-e1' };
const shown = ['Mia te envió una factura', {
  body: 'Lee un libro · $ 5.000', tag: 'inv1-e1', icon: '/icon-192.png', data: { invoiceId: 'inv1' },
}];

describe('push', () => {
  it('shows the notification', async () => {
    const sw = worker();
    await sw.push(json({ data: message }));
    expect(sw.showNotification).toHaveBeenCalledWith(...shown);
  });

  it('shows it with the app open too', async () => {
    const sw = worker([openApp().win]);
    await sw.push(json({ data: message }));
    expect(sw.showNotification).toHaveBeenCalledWith(...shown);
  });

  // iPhones take push away from an app that receives one and shows nothing
  it('passes a request id through into the notification data', async () => {
    const sw = worker();
    await sw.push(json({ data: { title: 'Mia pidió una actividad nueva', body: 'Ahorra', requestId: 's1_0', tag: 'req-s1_0' } }));
    const [, options] = sw.showNotification.mock.calls[0] as unknown as [string, { data: unknown }];
    expect(options.data).toEqual({ invoiceId: null, requestId: 's1_0' });
  });

  it.each(['../x', 'a/b', 5])('drops the invalid request id %s', async (requestId) => {
    const sw = worker();
    await sw.push(json({ data: { title: 't', requestId } }));
    const [, options] = sw.showNotification.mock.calls[0] as unknown as [string, { data: unknown }];
    expect(options.data).toEqual({ invoiceId: null });
  });

  it.each([
    ['no data', null],
    ['text that is not JSON', { json: () => { throw new SyntaxError('bad'); } }],
    ['JSON without our fields', json({})],
    ['null JSON', json(null)],
  ])('still shows something for %s', async (_name, data) => {
    const sw = worker();
    await sw.push(data);
    expect(sw.showNotification).toHaveBeenCalledOnce();
    const [title, options] = sw.showNotification.mock.calls[0] as unknown as [string, { data: unknown }];
    expect(title).toBe('Money Kids');
    expect(options.data).toEqual({ invoiceId: null });
  });
});

describe('tap', () => {
  it('takes the open app to the invoice', async () => {
    const { win, after } = openApp();
    const sw = worker([win]);
    const close = await sw.tap('inv1');
    expect(close).toHaveBeenCalled();
    expect(after.focus).toHaveBeenCalled();
    expect(win.navigate).toHaveBeenCalledWith('/invoice/inv1');
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it('opens the app when it is closed', async () => {
    const sw = worker();
    await sw.tap('inv1');
    expect(sw.openWindow).toHaveBeenCalledWith('/invoice/inv1');
  });

  it('opens a window when the open one cannot be moved', async () => {
    const sw = worker([openApp(async () => { throw new TypeError('not controlled'); }).win]);
    await sw.tap('inv1');
    expect(sw.openWindow).toHaveBeenCalledWith('/invoice/inv1');
  });

  it.each(['../kid', 'a/b', '', null, undefined, 5])('goes to the inbox for the id %s', async (id) => {
    const sw = worker();
    await sw.tap(id);
    expect(sw.openWindow).toHaveBeenCalledWith('/inbox');
  });

  it('opens the ideas page for a request, in the open app or a new window', async () => {
    const { win } = openApp();
    const open = worker([win]);
    await open.tap(null, 's1_0');
    expect(win.navigate).toHaveBeenCalledWith('/ideas');
    const closed = worker();
    await closed.tap(null, 's1_0');
    expect(closed.openWindow).toHaveBeenCalledWith('/ideas');
  });

  it.each(['../kid', 'a/b', '', 5])('ignores the invalid request id %s', async (id) => {
    const sw = worker();
    await sw.tap(null, id);
    expect(sw.openWindow).toHaveBeenCalledWith('/inbox');
  });

  it('keeps an invoice id first when both are present', async () => {
    const sw = worker();
    await sw.tap('inv1', 's1_0');
    expect(sw.openWindow).toHaveBeenCalledWith('/invoice/inv1');
  });
});
