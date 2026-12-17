import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import i18next from 'i18next';
import { initI18n, savedLanguage } from '../i18n/index.js';
import { clearFirestoreData, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { Settings } from './Settings.js';
import { hasPin, lockParentView, setPin } from '../lib/pin.js';

const familyId = 'famS';

beforeAll(async () => { await initI18n('es'); });

beforeEach(async () => {
  await clearFirestoreData();
  await signInTestParent('setparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
});

function renderScreen() {
  return render(<MemoryRouter><SessionProvider><Settings /></SessionProvider></MemoryRouter>);
}

async function fill(label: RegExp, value: string) {
  const input = await screen.findByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
}

describe('Settings coin piles', () => {
  it('prefills the inputs from the defaults', async () => {
    renderScreen();
    expect(await screen.findByLabelText(/montón pequeño/i)).toHaveValue('2000');
    expect(screen.getByLabelText(/montón mediano/i)).toHaveValue('5000');
    expect(screen.getByLabelText(/montón grande/i)).toHaveValue('10000');
  });

  it('saves amounts in minor units', async () => {
    renderScreen();
    await fill(/montón pequeño/i, '3000');
    await fill(/montón mediano/i, '6000');
    await fill(/montón grande/i, '12000');
    await userEvent.click(screen.getByRole('button', { name: /guardar montones/i }));
    await waitFor(async () => {
      expect((await getDocFromServer(doc(db, 'families', familyId))).get('coinPiles'))
        .toEqual({ small: 3000, medium: 6000, big: 12000 });
    }, { timeout: 5000 });
  });

  it('refuses piles that do not strictly increase and writes nothing', async () => {
    renderScreen();
    await fill(/montón pequeño/i, '5000');
    await fill(/montón mediano/i, '5000');
    await fill(/montón grande/i, '10000');
    await userEvent.click(screen.getByRole('button', { name: /guardar montones/i }));
    expect(await screen.findByText(/cada uno mayor/i)).toBeInTheDocument();
    expect((await getDocFromServer(doc(db, 'families', familyId))).get('coinPiles')).toBeUndefined();
  });
});

describe('Settings errors and language', () => {
  it('shows a PIN error inside the PIN section, not at the top of the page', async () => {
    renderScreen();
    const pinCard = await screen.findByRole('group', { name: /pin/i });
    await userEvent.type(within(pinCard).getByLabelText(/escribe el pin/i), '12');
    await userEvent.click(within(pinCard).getByRole('button', { name: /guardar pin/i }));
    expect(await within(pinCard).findByRole('alert')).toHaveTextContent(/4 y 8/);
  });

  it('remembers the chosen language for the next visit', async () => {
    // jsdom here has no usable localStorage; the same stub the kid tests use
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });
    try {
      expect(savedLanguage()).toBe('es');
      renderScreen();
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: /idioma/i }), 'en');
      expect(savedLanguage()).toBe('en');
    } finally {
      vi.unstubAllGlobals();
      await i18next.changeLanguage('es');
    }
  });
});

describe('Settings sign-out', () => {
  it('signs the adult out of this phone after a confirmation, and drops the PIN', async () => {
    await setPin('1234');
    lockParentView();
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /cerrar sesión/i }));
    const dialog = screen.getByRole('alertdialog');
    // "No" keeps the session
    await userEvent.click(within(dialog).getByRole('button', { name: /^no$/i }));
    expect(auth.currentUser).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /cerrar sesión/i }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /sí, cerrar/i }));
    await waitFor(() => expect(auth.currentUser).toBeNull());
    // a different adult signing in next is not locked out by this PIN
    expect(hasPin()).toBe(false);
  });

  it('a sign-out that fails leaves the phone as it was: same adult, same PIN', async () => {
    await setPin('1234');
    const fails = vi.spyOn(auth, 'signOut').mockRejectedValueOnce(new Error('nope'));
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, cerrar sesión' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(fails).toHaveBeenCalledOnce();
    expect(auth.currentUser).not.toBeNull();
    expect(hasPin()).toBe(true);
    fails.mockRestore();
  });
});
