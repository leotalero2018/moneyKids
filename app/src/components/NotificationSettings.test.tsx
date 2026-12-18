import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { disableNetwork, doc, enableNetwork, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { kv } from '../lib/storage.js';
import { turnOn } from '../notifications/notifications.js';
import { SessionProvider } from '../session/SessionContext.js';
import { clearFirestoreData, signInTestParent } from '../test/emulator.js';
import { fakePush } from '../test/fakePush.js';
import { NotificationPrompt } from './NotificationPrompt.js';
import { NotificationSettings } from './NotificationSettings.js';

const familyId = 'famNS';
const ON = /activadas en este teléfono/i;
const TURN_ON = { name: /activar notificaciones/i };
const TURN_OFF = { name: /^desactivar$/i };
const CARD = { name: /entérate cuando te envíen una factura/i };

beforeAll(async () => { await initI18n('es'); });

beforeEach(async () => {
  for (const key of ['device', 'on', 'dismissed']) kv().removeItem(`mk.notify.${key}`);
  await clearFirestoreData();
  await signInTestParent('notifyscreens');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
});

const owner = () => ({ familyId, uid: auth.currentUser!.uid });
type Fake = ReturnType<typeof fakePush>;
const settings = ({ push }: Fake) => render(<SessionProvider><NotificationSettings push={push} /></SessionProvider>);
// the marker says the session is ready, so "the card is not there" means hidden, not loading
const inbox = ({ push }: Fake) => render(
  <SessionProvider><NotificationSettings push={push} /><NotificationPrompt push={push} /></SessionProvider>,
);

describe('the Ajustes card', () => {
  it.each([
    [{}, /te avisamos cada vez/i, true],
    [{ permission: 'denied' }, /tiene bloqueadas las notificaciones/i, false],
    [{ needsInstall: true }, /agrega money kids a la pantalla de inicio/i, false],
    [{ supported: false }, /no admite notificaciones/i, false],
  ] as const)('for %o says what can be done', async (phone, text, offers) => {
    settings(fakePush(phone));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryAllByRole('button', TURN_ON)).toHaveLength(offers ? 1 : 0);
    expect(screen.queryByRole('button', TURN_OFF)).toBeNull();
  });

  it('turns on and off', async () => {
    settings(fakePush());
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    expect(await screen.findByText(ON)).toBeInTheDocument();
    expect(screen.queryByRole('button', TURN_ON)).toBeNull();
    await userEvent.click(screen.getByRole('button', TURN_OFF));
    expect(await screen.findByRole('button', TURN_ON)).toBeInTheDocument();
    expect(screen.queryByText(ON)).toBeNull();
  });

  it('says a failed turn-on failed', async () => {
    const fake = fakePush();
    fake.push.getToken.mockRejectedValueOnce(new Error('offline'));
    settings(fake);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo cambiar/i);
    expect(screen.getByRole('button', TURN_ON)).toBeEnabled();
  });

  it('says it may take a while, only while it is working', async () => {
    const fake = fakePush();
    let answer = (_: string) => {};
    fake.push.getToken.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    settings(fake);
    const button = await screen.findByRole('button', TURN_ON);
    expect(screen.queryByText(/puede tardar/i)).toBeNull();
    await userEvent.click(button);
    expect(await screen.findByText(/puede tardar/i)).toBeInTheDocument();
    answer('tok1');
    expect(await screen.findByText(ON)).toBeInTheDocument();
    expect(screen.queryByText(/puede tardar/i)).toBeNull();
  });

  it.each([
    ['permission-timeout', /ábrela en chrome/i],
    ['phone-timeout', /google no terminó de registrar este teléfono/i],
    ['messaging/token-subscribe-failed', /no se pudo cambiar/i],
  ])('a %s failure says what to try, and its code', async (code, text) => {
    const fake = fakePush();
    fake.push.getToken.mockRejectedValueOnce(Object.assign(new Error('secret detail'), { code }));
    settings(fake);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent(code);
    expect(alert).not.toHaveTextContent('secret detail');
    expect(screen.getByRole('button', TURN_ON)).toBeEnabled();
  });

  it('shows a failure that came with an empty code', async () => {
    const fake = fakePush();
    fake.push.getToken.mockRejectedValueOnce(Object.assign(new Error('x'), { code: '' }));
    settings(fake);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    expect(await screen.findByRole('alert')).toHaveTextContent('(unknown)');
  });

  it('leaves the reason of a failure in the console: it may be our setup, not their internet', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = fakePush();
    fake.push.getToken.mockRejectedValueOnce(Object.assign(new Error('secret detail'), { code: 'messaging/token-subscribe-failed' }));
    settings(fake);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    await screen.findByRole('alert');
    expect(warn).toHaveBeenCalledWith(expect.any(String), 'messaging/token-subscribe-failed');
    warn.mockRestore();
  });

  it('notices when the parent comes back from allowing it in the phone\'s settings', async () => {
    const fake = fakePush({ permission: 'denied' });
    settings(fake);
    await screen.findByText(/tiene bloqueadas/i);
    fake.phone.permission = 'default';
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByRole('button', TURN_ON)).toBeInTheDocument();
  });

  it('turns off without internet too: the phone stops receiving', async () => {
    const fake = fakePush();
    await turnOn(db, fake.push, owner());
    settings(fake);
    const off = await screen.findByRole('button', TURN_OFF);
    await disableNetwork(db);
    try {
      await userEvent.click(off);
      await waitFor(() => expect(screen.queryByText(ON)).toBeNull(), { timeout: 8000 });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(fake.phone.subscribed).toBe(false);
    } finally {
      await enableNetwork(db);
    }
  }, 15_000);

  it('renews the phone\'s token when opened', async () => {
    const fake = fakePush();
    await turnOn(db, fake.push, owner());
    fake.push.getToken.mockClear();
    settings(fake);
    await screen.findByText(ON);
    expect(fake.push.getToken).toHaveBeenCalled();
  });
});

describe('the inbox card', () => {
  it('turns notifications on and goes away', async () => {
    const fake = fakePush();
    render(<SessionProvider><NotificationPrompt push={fake.push} /></SessionProvider>);
    await screen.findByRole('group', CARD);
    await userEvent.click(screen.getByRole('button', TURN_ON));
    await expect.poll(() => screen.queryByRole('group', CARD)).toBeNull();
    expect(fake.push.getToken).toHaveBeenCalledOnce();
  });

  it('tells an iPhone browser how to install, with nothing to turn on yet', async () => {
    render(<SessionProvider><NotificationPrompt push={fakePush({ needsInstall: true }).push} /></SessionProvider>);
    const card = await screen.findByRole('group', CARD);
    expect(card).toHaveTextContent(/pantalla de inicio/i);
    expect(screen.queryByRole('button', TURN_ON)).toBeNull();
  });

  it.each([
    ['blocked', { permission: 'denied' }, /tiene bloqueadas/i],
    ['unsupported', { supported: false }, /no admite/i],
  ] as const)('is not shown when %s', async (_state, phone, ready) => {
    inbox(fakePush(phone));
    await screen.findByText(ready);
    expect(screen.queryByRole('group', CARD)).toBeNull();
  });

  it('is not shown once on', async () => {
    const fake = fakePush();
    await turnOn(db, fake.push, owner());
    inbox(fake);
    await screen.findByText(ON);
    expect(screen.queryByRole('group', CARD)).toBeNull();
  });

  it('"Ahora no" hides it for good', async () => {
    const fake = fakePush();
    const first = inbox(fake);
    await screen.findByRole('group', CARD);
    await userEvent.click(screen.getByRole('button', { name: /ahora no/i }));
    expect(screen.queryByRole('group', CARD)).toBeNull();
    first.unmount();
    inbox(fake);
    await screen.findByText(/te avisamos cada vez/i);
    expect(screen.queryByRole('group', CARD)).toBeNull();
  });

  it('says so when turning on fails, and stays', async () => {
    const fake = fakePush();
    fake.push.getToken.mockRejectedValueOnce(new Error('offline'));
    render(<SessionProvider><NotificationPrompt push={fake.push} /></SessionProvider>);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo cambiar/i);
    expect(screen.getByRole('button', TURN_ON)).toBeEnabled();
  });

  it('explains how to undo a "no" given to the phone, instead of vanishing', async () => {
    render(<SessionProvider><NotificationPrompt push={fakePush({ answer: 'denied' }).push} /></SessionProvider>);
    await userEvent.click(await screen.findByRole('button', TURN_ON));
    expect(await screen.findByText(/tiene bloqueadas las notificaciones/i)).toBeInTheDocument();
  });
});
