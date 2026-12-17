import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signOut } from 'firebase/auth';
import { collection, doc, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { auth, db, kidBundle, parentFb } from './firebase.js';
import { callables } from './lib/callables.js';
import { initI18n } from './i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestKid, signInTestParent } from './test/emulator.js';
import { forgetKidProfile, rememberKidProfile } from './kid/kidProfiles.js';
import { forgetPhoneOnSignOut, turnOn } from './notifications/notifications.js';
import { fakePush } from './test/fakePush.js';
import { App } from './App.js';

// the browser's push APIs do not exist here; everything above them is real
const fake = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./notifications/pushClient.js', () => ({
  webPush: new Proxy({}, { get: (_t, key) => (fake.current as Record<string | symbol, unknown>)[key] }),
}));
fake.current = fakePush({ configured: false }).push;

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); });

describe('App routing by session status', () => {
  it('shows sign-in when signed out', async () => {
    await signOut(auth);
    render(<App />);
    await waitFor(() => expect(screen.getByRole('heading', { name: /entrar/i })).toBeInTheDocument());
  });
  it('shows family creation for a parent with no family', async () => {
    await signInTestParent('brandnew');
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText(/nombre de la familia/i)).toBeInTheDocument());
  });
});

describe('App start', () => {
  it('renews this phone\'s notification token', async () => {
    await signInTestParent('appstart');
    const uid = auth.currentUser!.uid;
    const batch = writeBatch(db);
    batch.set(doc(db, 'families/famStart'), {
      name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
    });
    batch.set(doc(db, 'families/famStart/members', uid), { role: 'parent', displayName: 'Leo' });
    batch.set(doc(db, 'parentIndex', uid), { familyId: 'famStart' });
    await batch.commit();
    const { push, phone } = fakePush();
    fake.current = push;
    await turnOn(db, push, { familyId: 'famStart', uid });
    phone.token = 'renewed';
    render(<App />);
    await waitFor(async () => {
      const devices = await getDocsFromServer(collection(db, `families/famStart/members/${uid}/devices`));
      expect(devices.docs.map((d) => d.get('token'))).toEqual(['renewed']);
    }, { timeout: 5000 });
  });
});

describe('notifications an adult left on this phone', () => {
  it('are stopped at the next start, or when the internet is back, with nobody signed in', async () => {
    await signInTestParent('leftover');
    const owner = { familyId: 'famLeft', uid: auth.currentUser!.uid };
    const batch = writeBatch(db);
    batch.set(doc(db, 'families/famLeft'), {
      name: 'T', language: 'es', currency: 'COP', createdBy: owner.uid, deductionRules: [],
    });
    batch.set(doc(db, 'families/famLeft/members', owner.uid), { role: 'parent', displayName: 'Leo' });
    await batch.commit();
    const { push, phone } = fakePush();
    fake.current = push;
    await turnOn(db, push, owner);
    push.disconnect.mockRejectedValue(new Error('not now'));
    await forgetPhoneOnSignOut(db, push, owner);
    await signOut(auth);
    push.disconnect.mockClear();
    window.history.pushState({}, '', '/kid');
    render(<App />);
    await waitFor(() => expect(push.disconnect).toHaveBeenCalled());
    expect(phone.subscribed).toBe(true);
    push.disconnect.mockImplementation(async () => { phone.subscribed = false; });
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(phone.subscribed).toBe(false));
  });
});

describe('an adult signs out of a kid\'s phone', () => {
  it('the kid keeps working, and the adult can come back to live data', async () => {
    fake.current = fakePush({ configured: false }).push;
    await signInTestParent('leaver');
    const uid = auth.currentUser!.uid;
    const batch = writeBatch(db);
    batch.set(doc(db, 'families/famLeave'), {
      name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
    });
    batch.set(doc(db, 'families/famLeave/members', uid), { role: 'parent', displayName: 'Leo' });
    batch.set(doc(db, 'parentIndex', uid), { familyId: 'famLeave' });
    await batch.commit();
    const kid = { name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 7000, savingsBalance: 0 };
    await seedDoc('families/famLeave/kids/k1', kid);
    const { data } = await callables(parentFb).createJoinCode({ familyId: 'famLeave', kidId: 'k1' });
    await signInTestKid(data.code);
    const appName = kidBundle().app.name;
    rememberKidProfile({ appName, kidId: 'k1', familyId: 'famLeave', name: 'Mia' });

    window.history.pushState({}, '', '/settings');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }, { timeout: 5000 }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cerrar sesión' }));
    await waitFor(() => expect(auth.currentUser).toBeNull());
    // the phone is handed over: straight to the kid, not to an adult sign-in
    await waitFor(() => expect(window.location.pathname).toBe('/kid'));
    expect(await screen.findByTestId('spendable', {}, { timeout: 5000 })).toHaveTextContent(/7[.,]?000/);
    cleanup();

    // the same page, without a reload: the adult comes back and sees live data
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /entrar/i })).toBeInTheDocument();
    await signInTestParent('leaver');
    expect(await screen.findByRole('heading', { name: /facturas pendientes/i }, { timeout: 5000 })).toBeInTheDocument();
    await signOut(auth);
    cleanup();

    // and the kid, with no adult signed in, still gets fresh numbers
    window.history.pushState({}, '', '/kid');
    render(<App />);
    expect(await screen.findByTestId('spendable', {}, { timeout: 5000 })).toHaveTextContent(/7[.,]?000/);
    await seedDoc('families/famLeave/kids/k1', { ...kid, spendableBalance: 9000 });
    await waitFor(() => expect(screen.getByTestId('spendable')).toHaveTextContent(/9[.,]?000/), { timeout: 5000 });
    forgetKidProfile(appName);
  });
});
