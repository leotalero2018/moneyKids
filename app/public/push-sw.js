/*
 * Invoice and activity-request notifications. Loaded into the generated
 * service worker by Workbox's `importScripts` (app/vite.config.ts), so it is plain JavaScript, unbundled.
 *
 * It handles `push` itself instead of loading Firebase's worker code. That is
 * why a notification also shows while the app is open: Firebase's own worker
 * would hand the message to the page instead.
 */
(() => {
  const VALID_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const validId = (id) => (typeof id === 'string' && VALID_ID.test(id) ? id : null);

  function read(data) {
    try {
      return data.json().data ?? {};
    } catch {
      return {};
    }
  }

  self.addEventListener('push', (event) => {
    // always shows something: iPhones take push away from an app that does not
    const message = read(event.data);
    const data = { invoiceId: validId(message.invoiceId) };
    const requestId = validId(message.requestId);
    if (requestId) data.requestId = requestId;
    event.waitUntil(self.registration.showNotification(message.title || 'Money Kids', {
      body: message.body ?? '',
      tag: message.tag,
      icon: '/icon-192.png',
      data,
    }));
  });

  async function open(path) {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows[0]) {
      try {
        // navigating loads a new page, which is a new client: the old one
        // cannot be focused any more
        const moved = await windows[0].navigate(path);
        await (moved ?? windows[0]).focus();
        return;
      } catch {
        // a window this worker does not control yet cannot be moved
      }
    }
    await self.clients.openWindow(path);
  }

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const id = validId(event.notification.data?.invoiceId);
    const requestId = validId(event.notification.data?.requestId);
    // a full load, so the PIN screen comes first when the adult view is locked
    event.waitUntil(open(id ? `/invoice/${id}` : requestId ? '/ideas' : '/inbox'));
  });
})();
