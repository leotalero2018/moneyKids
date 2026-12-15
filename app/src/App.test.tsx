import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { signOut } from 'firebase/auth';
import { collection, doc, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { initI18n } from './i18n/index.js';
import { clearFirestoreData, signInTestParent } from './test/emulator.js';
import { turnOn } from './notifications/notifications.js';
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
