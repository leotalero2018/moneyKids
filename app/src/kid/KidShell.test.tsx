import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { doc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from '../lib/callables.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { KidSessionProvider } from './KidSessionContext.js';
import { KidShell } from './KidShell.js';
import { clearPin, isParentViewLocked, setPin } from '../lib/pin.js';
import { fireEvent } from '@testing-library/react';
import { afterEach } from 'vitest';
import { VoiceProvider, type VoicePlayer } from '../voice/VoiceContext.js';
import { installFakeSpeech, uninstallFakeSpeech, type FakeSpeech } from '../test/fakeSpeech.js';

const familyId = 'famShell';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });

async function seedKid(birthYear: number): Promise<string> {
  await signInTestParent('shellparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), {
    role: 'parent', displayName: 'Leo',
  });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

function renderShell() {
  return render(
    <MemoryRouter initialEntries={['/kid']}>
      <KidSessionProvider><KidShell /></KidSessionProvider>
    </MemoryRouter>,
  );
}

describe('KidShell', () => {
  it('asks for a code when no kid is signed in', async () => {
    renderShell();
    await waitFor(() => expect(screen.getByLabelText(/código/i)).toBeInTheDocument());
  });

  it('has the map as the second tab', async () => {
    await signInTestKid(await seedKid(2016));
    renderShell();
    const nav = await screen.findByRole('navigation');
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('aria-label')))
      .toEqual(['Inicio', 'Mapa', 'Nueva factura', 'Mis facturas']);
    expect(within(nav).getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/kid/map');
  });

  it('stamps the age mode on the document root so tokens can key off it', async () => {
    await signInTestKid(await seedKid(2020)); // age 6
    renderShell();
    await waitFor(() => expect(document.documentElement.dataset.ageMode).toBe('5-8'));
  });

  it('locks the adult view as soon as a kid is in, so typing / asks for the PIN', async () => {
    clearPin();
    await setPin('1234');
    await signInTestKid(await seedKid(2020));
    renderShell();
    await waitFor(() => expect(isParentViewLocked()).toBe(true));
    clearPin();
  });

  it('offers "Volver con un adulto" only when a parent is signed in on this phone', async () => {
    await signInTestKid(await seedKid(2016)); // seedKid signs the parent in too
    const { unmount } = renderShell();
    const handBack = await screen.findByRole('button', { name: /volver con un adulto/i });
    // an adult's step: it acts at once, never read first
    expect(handBack.closest('[data-read-first="off"]')).not.toBeNull();
    unmount();
    // a kid-only phone: nobody to hand it back to
    await signOut(parentFb.auth);
    renderShell();
    await screen.findByRole('link', { name: /cambiar de niño/i });
    expect(screen.queryByRole('button', { name: /volver con un adulto/i })).toBeNull();
  });

  it('uses the older band for a teenager', async () => {
    await signInTestKid(await seedKid(2011)); // age 15
    renderShell();
    await waitFor(() => expect(document.documentElement.dataset.ageMode).toBe('12-16'));
  });

  describe('5-8: every option reads itself before it is chosen', () => {
    let fake: FakeSpeech;
    // mute is remembered across visits: the mute test must not leave the next one silent
    beforeEach(() => { globalThis.localStorage?.removeItem('mk.voice.muted'); fake = installFakeSpeech({ voices: [{ lang: 'es-CO', name: 'es' }] }); });
    afterEach(() => { uninstallFakeSpeech(); globalThis.localStorage?.removeItem('mk.voice.muted'); });
    const spoken = () => fake.spoken.map((x) => x.text);
    const tap = (el: Element) => fireEvent.click(el, { detail: 1 });

    function Where() { return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>; }
    function renderVoiced(path = '/kid') {
      const player: VoicePlayer = { play: async () => {}, stop: () => {} };
      return render(
        <MemoryRouter initialEntries={[path]}>
          <VoiceProvider player={player}>
            <KidSessionProvider>
              <Routes><Route path="/kid/*" element={<><KidShell /><Where /></>} /></Routes>
            </KidSessionProvider>
          </VoiceProvider>
        </MemoryRouter>,
      );
    }
    async function seedActivity() {
      await seedDoc(`families/${familyId}/activities/act1`, {
        titleEs: 'Lee un libro y cuéntamelo', titleEn: 'Read a book', descriptionEs: 'Léelo con un adulto',
        descriptionEn: 'Read it with an adult', suggestedPrice: 5000, category: 'learn',
        repeatable: true, active: true, createdBy: 'p1', createdAt: new Date(),
      });
    }

    it('5-8 tab reads first', async () => {
      await signInTestKid(await seedKid(2020));
      renderVoiced();
      const tab = await screen.findByRole('link', { name: 'Mis facturas' });
      tap(tab);
      expect(spoken()).toEqual(['Mis facturas']);
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/kid$/);
      tap(tab);
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/kid/invoices'));
    });

    it('8-12 is unchanged', async () => {
      await signInTestKid(await seedKid(2016));
      renderVoiced();
      tap(await screen.findByRole('link', { name: 'Mis facturas' }));
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/kid/invoices'));
      expect(spoken()).toEqual([]);
    });

    it('mute and replay act at once', async () => {
      await signInTestKid(await seedKid(2020));
      renderVoiced();
      const mute = await screen.findByRole('button', { name: /silenciar/i });
      tap(mute);
      expect(mute).toHaveAttribute('aria-pressed', 'true');
      expect(spoken()).toEqual([]);
    });

    it('activity says title and description', async () => {
      const code = await seedKid(2020);
      await seedActivity();
      await signInTestKid(code);
      renderVoiced();
      const option = await screen.findByRole('link', { name: 'Lee un libro y cuéntamelo' });
      tap(option);
      expect(spoken()).toEqual(['Lee un libro y cuéntamelo. Léelo con un adulto']);
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/kid$/);
      tap(option);
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/kid/new?activity=act1'));
    });

    it('pillar tile reads then opens', async () => {
      const code = await seedKid(2020);
      await seedActivity();
      await signInTestKid(code);
      renderVoiced('/kid/new');
      const learn = await screen.findByRole('button', { name: /aprender/i });
      tap(learn);
      expect(spoken()).toEqual(['Aprender']);
      expect(screen.queryByRole('link', { name: 'Lee un libro y cuéntamelo' })).toBeNull();
      tap(learn);
      expect(await screen.findByRole('link', { name: 'Lee un libro y cuéntamelo' })).toBeInTheDocument();
    });

    it('price pile chooses on first tap', async () => {
      await signInTestKid(await seedKid(2020));
      renderVoiced('/kid/new');
      const help = await screen.findByRole('button', { name: /ayudar/i });
      tap(help);
      tap(help);
      const pile = await screen.findByRole('button', { name: /2[.,]?000/ });
      fake.spoken.length = 0;
      tap(pile);
      expect(pile).toHaveAttribute('aria-pressed', 'true');
      expect(spoken()).toEqual([]);
    });
  });
});
