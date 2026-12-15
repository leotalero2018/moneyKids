import { describe, it, expect, vi, afterEach } from 'vitest';
import { fcmSender } from './pushSender.js';

const message = { title: 'Mia te envió una factura', body: 'Lee · $ 5.000', invoiceId: 'inv1', tag: 'inv1-e1' };
const failing = (error: unknown) => fcmSender({ send: async () => { throw error; } });
const coded = (code: string) => Object.assign(new Error(`bad token SECRET-TOKEN for ${message.title}`), { code });

afterEach(() => { vi.restoreAllMocks(); });

describe('fcmSender', () => {
  it('sends data only, so the app\'s own worker shows it', async () => {
    const send = vi.fn(async () => 'id');
    expect(await fcmSender({ send })('tok', message)).toBe('sent');
    expect(send).toHaveBeenCalledWith({
      token: 'tok', data: message, webpush: { headers: { TTL: '86400', Urgency: 'high' } },
    });
  });

  it.each(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'])(
    '%s means the phone is gone', async (code) => {
      expect(await failing(coded(code))('SECRET-TOKEN', message)).toBe('gone');
    });

  it.each([coded('messaging/invalid-argument'), coded('messaging/internal-error'), new Error('SECRET-TOKEN offline')])(
    'anything else is tried again, and logged without the token or the text', async (error) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(await failing(error)('SECRET-TOKEN', message)).toBe('retry');
      const logged = JSON.stringify(warn.mock.calls);
      expect(warn).toHaveBeenCalledOnce();
      expect(logged).toContain('inv1-e1');
      expect(logged).not.toContain('SECRET-TOKEN');
      expect(logged).not.toContain('Mia');
    });
});
