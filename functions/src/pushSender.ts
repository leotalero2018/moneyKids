import type { Messaging } from 'firebase-admin/messaging';
import type { SendPush } from './notifyInvoiceSent.js';

/** Only these say the phone itself is gone; any other failure may pass. */
const GONE = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/**
 * Data-only on purpose: with a `notification` key the browser SDKs may show
 * their own, and app/public/push-sw.js is the one place that shows it.
 */
export function fcmSender(messaging: Pick<Messaging, 'send'>): SendPush {
  return async (token, message) => {
    try {
      await messaging.send({
        token,
        // FCM data values must be strings: leave out the keys a message does not have
        data: Object.fromEntries(Object.entries(message).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
        webpush: { headers: { TTL: '86400', Urgency: 'high' } },
      });
      return 'sent';
    } catch (e) {
      const code = String((e as { code?: unknown } | null)?.code ?? 'unknown');
      if (GONE.has(code)) return 'gone';
      // the code only: error messages can quote the token
      console.warn('push failed, will retry', { tag: message.tag, code });
      return 'retry';
    }
  };
}
