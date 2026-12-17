import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { VoiceProvider, type VoicePlayer } from '../../voice/VoiceContext.js';
import { amountClips } from '../../voice/amountClips.js';
import { installFakeSpeech, uninstallFakeSpeech, type FakeSpeech } from '../../test/fakeSpeech.js';
import { KidHome } from './KidHome.js';
import { KidAvatar } from './KidAvatar.js';

const familyId = 'famHome';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });

async function seedAll(
  deductionsEnabled: boolean, ageModeOverride?: string, spendable = 7000, ideasEnabled = false,
): Promise<string> {
  await signInTestParent('homeparent');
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

  // activities go in a SEPARATE write, after the family batch has landed:
  // the activity rule authorizes through isFamilyParent(), which uses
  // exists() on the member doc, and exists() sees only pre-batch state — so
  // an activity created in the same batch as its family is always denied
  await setDoc(doc(parentFb.db, `families/${familyId}/activities/act1`), {
    titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: 'Cuéntamelo',
    descriptionEn: 'Tell me about it', suggestedPrice: 5000, category: 'learn',
    repeatable: true, active: true, createdBy: uid, createdAt: serverTimestamp(),
  });
  await setDoc(doc(parentFb.db, `families/${familyId}/activities/act2`), {
    titleEs: 'Actividad guardada', titleEn: 'Archived activity', descriptionEs: '',
    descriptionEn: '', suggestedPrice: 1000, category: 'help',
    repeatable: true, active: false, createdBy: uid, createdAt: serverTimestamp(),
  });
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled, ...(ageModeOverride ? { ageModeOverride } : {}),
    spendableBalance: spendable, savingsBalance: 2000, ...(ideasEnabled ? { ideasEnabled } : {}),
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

const MANIFEST: Record<string, string> = {};
for (const id of ['home_welcome', 'home_balance_lead', 'cheer_generic', 'n7', 'thousand', 'cur_COP_many', 'cur_COP_one']) {
  MANIFEST[`es/${id}`] = `voice/es/${id}.mp3`;
}
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
  };
}
let play: ReturnType<typeof vi.fn<(urls: string[]) => Promise<void>>>;
beforeEach(() => {
  play = vi.fn<(urls: string[]) => Promise<void>>(async () => {});
  vi.stubGlobal('localStorage', memoryStorage());
  const realFetch = globalThis.fetch;
  // only the voice manifest is stubbed; the emulators still need the real fetch
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
    String(input).endsWith('/voice/manifest.json')
      ? { ok: true, json: async () => MANIFEST }
      : realFetch(input, init)
  )));
});
afterEach(() => { vi.unstubAllGlobals(); });

function renderHome() {
  const player: VoicePlayer = { play, stop: vi.fn() };
  return render(
    <MemoryRouter>
      <VoiceProvider player={player} manifestUrl="/voice/manifest.json">
        <KidSessionProvider><KidHome /></KidSessionProvider>
      </VoiceProvider>
    </MemoryRouter>,
  );
}

describe('KidHome', () => {
  it('an avatar earned on the map has a gold ring; a free one does not', async () => {
    await signInTestKid(await seedAll(true));
    const kid = {
      name: 'Mia', birthYear: 2016, deductionsEnabled: true, spendableBalance: 7000, savingsBalance: 2000, mapSteps: 5,
    };
    await seedDoc(`families/${familyId}/kids/k1`, { ...kid, avatar: 'robot' });
    renderHome();
    const link = await screen.findByRole('link', { name: 'Cambiar mi personaje' });
    expect(link).toHaveTextContent('🤖');
    expect(link).toHaveClass('avatar-earned');
    await seedDoc(`families/${familyId}/kids/k1`, { ...kid, avatar: 'trex' });
    await waitFor(() => expect(screen.getByRole('link', { name: 'Cambiar mi personaje' })).toHaveTextContent('🦖'));
    expect(screen.getByRole('link', { name: 'Cambiar mi personaje' })).not.toHaveClass('avatar-earned');
  });

  it('shows the spendable balance and, with deductions on, the savings one', async () => {
    await signInTestKid(await seedAll(true));
    renderHome();
    await waitFor(() => expect(screen.getByTestId('spendable')).toHaveTextContent(/7[.,]?000/));
    expect(screen.getByTestId('savings')).toHaveTextContent(/2[.,]?000/);
  });

  it('hides the savings balance when the kid has deductions off', async () => {
    await signInTestKid(await seedAll(false));
    renderHome();
    await waitFor(() => expect(screen.getByTestId('spendable')).toBeInTheDocument());
    // nothing is being withheld, so a second balance would only confuse
    expect(screen.queryByTestId('savings')).toBeNull();
  });

  it('hides a one-time activity the kid has already had approved', async () => {
    // the spec asks for this as a courtesy: the approval function is what
    // actually prevents double payment, but offering an activity that can
    // only be refused is a bad screen
    const code = await seedAll(true);
    await seedDoc(`families/${familyId}/activities/once1`, {
      titleEs: 'Solo una vez', titleEn: 'One time only', descriptionEs: '', descriptionEn: '',
      suggestedPrice: 2000, category: 'ideas', repeatable: false, active: true,
      createdBy: 'p1', createdAt: new Date(),
    });
    await seedDoc(`families/${familyId}/invoices/done1`, {
      kidId: 'k1', activityId: 'once1', description: 'ya', photoPaths: [],
      status: 'approved', requestedAmount: 2000, approvedAmount: 2000, netAmount: 2000,
      deductions: [], eventCount: 2, createdAt: new Date(),
    });
    await signInTestKid(code);
    renderHome();
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Solo una vez/ })).toBeNull();
  });

  it('keeps showing a repeatable activity the kid has already been paid for', async () => {
    const code = await seedAll(true);
    await seedDoc(`families/${familyId}/invoices/done2`, {
      kidId: 'k1', activityId: 'act1', description: 'ya', photoPaths: [],
      status: 'approved', requestedAmount: 5000, approvedAmount: 5000, netAmount: 5000,
      deductions: [], eventCount: 2, createdAt: new Date(),
    });
    await signInTestKid(code);
    renderHome();
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
  });

  it('celebrates a new approval once, never the old ones', async () => {
    const code = await seedAll(true, '8-12');
    for (const [id, net] of [['old1', 1000], ['new1', 7000]] as const) {
      await seedDoc(`families/${familyId}/invoices/${id}`, {
        kidId: 'k1', activityId: null, description: 'ya', photoPaths: [],
        status: 'approved', requestedAmount: net, approvedAmount: net, netAmount: net,
        deductions: id === 'new1'
          ? [{ nameEs: 'Ahorro', nameEn: 'Savings', basisPoints: 2000, amount: 2000, destination: 'savings' }]
          : [],
        eventCount: 2, createdAt: new Date(),
      });
    }
    localStorage.setItem('mk.celebrated.famHome.k1', JSON.stringify(['old1']));
    await signInTestKid(code);
    renderHome();
    expect(await screen.findByTestId('celebrate')).toHaveTextContent(/7[.,]?000/);
    expect(screen.getByRole('status')).toHaveTextContent(/2[.,]?000/);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByTestId('celebrate')).toBeNull());
    expect(JSON.parse(localStorage.getItem('mk.celebrated.famHome.k1')!)).toEqual(['old1', 'new1']);
  });

  it('first run on a device does not celebrate old approvals', async () => {
    const code = await seedAll(true, '8-12');
    await seedDoc(`families/${familyId}/invoices/old1`, {
      kidId: 'k1', activityId: null, description: 'ya', photoPaths: [],
      status: 'approved', requestedAmount: 1000, approvedAmount: 1000, netAmount: 1000,
      deductions: [], eventCount: 2, createdAt: new Date(),
    });
    await signInTestKid(code);
    renderHome();
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
    expect(screen.queryByTestId('celebrate')).toBeNull();
  });

  describe('a punishment', () => {
    beforeEach(() => { speech = installFakeSpeech(); });
    afterEach(() => { uninstallFakeSpeech(); });
    let speech: FakeSpeech;

    const punish = () => seedDoc(`families/${familyId}/ledger/punishment_req-0001`, {
      kidId: 'k1', type: 'punishment', balance: 'spendable', amount: 2000, reason: 'hit', note: 'Pídele perdón',
      createdBy: 'p1', at: new Date(),
    });
    const said = () => play.mock.calls.flatMap(([urls]) => urls).join(' ');

    it('5-8: shows and reads it instead of the welcome, which comes after Entendido', async () => {
      const code = await seedAll(false, '5-8');
      await punish();
      await signInTestKid(code);
      renderHome();
      const card = await screen.findByTestId('punishment-card');
      expect(card).toHaveTextContent(/porque pegaste/);
      expect(card).toHaveTextContent(/Ahora tienes \$\s*7\.000/);
      await waitFor(() => expect(speech.spoken).toHaveLength(1));
      expect(said()).not.toContain('home_welcome');
      await userEvent.click(within(card).getByRole('button', { name: 'Entendido' }));
      expect(screen.queryByTestId('punishment-card')).toBeNull();
      await waitFor(() => expect(said()).toContain('home_welcome'));
    });

    it('5-8: waits for a celebration to finish before showing or talking', async () => {
      const code = await seedAll(false, '5-8');
      await punish();
      await seedDoc(`families/${familyId}/invoices/new1`, {
        kidId: 'k1', activityId: null, description: 'ya', photoPaths: [], status: 'approved',
        requestedAmount: 1000, approvedAmount: 1000, netAmount: 1000, deductions: [], eventCount: 2, createdAt: new Date(),
      });
      localStorage.setItem('mk.celebrated.famHome.k1', '[]');
      await signInTestKid(code);
      renderHome();
      await screen.findByTestId('celebrate');
      await new Promise((r) => setTimeout(r, 600));
      expect(screen.queryByTestId('punishment-card')).toBeNull();
      expect(speech.spoken).toHaveLength(0);
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      expect(await screen.findByTestId('punishment-card')).toBeInTheDocument();
      await waitFor(() => expect(speech.spoken).toHaveLength(1));
    });

    it('5-8: given back while the card is open, the kid is told', async () => {
      const code = await seedAll(false, '5-8');
      await punish();
      await signInTestKid(code);
      renderHome();
      expect(await screen.findByTestId('punishment-card')).toHaveTextContent(/Te quitaron/);
      await waitFor(() => expect(speech.spoken).toHaveLength(1));
      await seedDoc(`families/${familyId}/ledger/undo_punishment_req-0001`, {
        kidId: 'k1', type: 'punishment-undo', balance: 'spendable', amount: 2000, undoes: 'punishment_req-0001',
        createdBy: 'p1', at: new Date(),
      });
      await waitFor(() => expect(screen.getByTestId('punishment-card')).toHaveTextContent(/Te devolvieron/));
      await waitFor(() => expect(speech.spoken.at(-1)!.text).toContain('Te devolvieron'));
    });

    it('5-8: the welcome does not talk over a celebration', async () => {
      const code = await seedAll(false, '5-8');
      await seedDoc(`families/${familyId}/invoices/new1`, {
        kidId: 'k1', activityId: null, description: 'ya', photoPaths: [], status: 'approved',
        requestedAmount: 1000, approvedAmount: 1000, netAmount: 1000, deductions: [], eventCount: 2, createdAt: new Date(),
      });
      localStorage.setItem('mk.celebrated.famHome.k1', '[]');
      await signInTestKid(code);
      renderHome();
      await screen.findByTestId('celebrate');
      await new Promise((r) => setTimeout(r, 600));
      expect(said()).not.toContain('home_welcome');
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
      await waitFor(() => expect(said()).toContain('home_welcome'));
    });

    it.each(['8-12', '12-16'])('%s: shows it and says nothing by itself', async (mode) => {
      const code = await seedAll(false, mode);
      await punish();
      await signInTestKid(code);
      renderHome();
      expect(await screen.findByTestId('punishment-card')).toHaveTextContent('“Pídele perdón”');
      await new Promise((r) => setTimeout(r, 500));
      expect(speech.spoken).toHaveLength(0);
    });
  });

  it('lists only active activities, with their suggested price', async () => {
    await signInTestKid(await seedAll(true));
    renderHome();
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Actividad guardada/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Lee un libro/ }).getAttribute('href'))
      .toContain('/kid/new?activity=act1');
  });

  it('8-12: lists titles and plays nothing on its own', async () => {
    await signInTestKid(await seedAll(true, '8-12'));
    renderHome();
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(play).not.toHaveBeenCalled();
  });

  it('offers ✨ Más ideas after the activities, linking to /kid/ideas, once a parent turned ideas on', async () => {
    await signInTestKid(await seedAll(true, '8-12', 7000, true));
    renderHome();
    await screen.findByRole('heading', { name: /Lee un libro/ });
    const more = screen.getByRole('link', { name: 'Más ideas' });
    expect(more).toHaveTextContent('✨');
    expect(more).toHaveAttribute('href', '/kid/ideas');
  });

  it('does not offer ✨ Más ideas while a parent has not turned ideas on', async () => {
    await signInTestKid(await seedAll(true, '8-12'));
    renderHome();
    await screen.findByRole('heading', { name: /Lee un libro/ });
    expect(screen.queryByRole('link', { name: 'Más ideas' })).toBeNull();
  });

  it('offers ✨ Más ideas when there are no activities yet, too', async () => {
    const code = await seedAll(true, '8-12', 7000, true);
    await seedDoc(`families/${familyId}/activities/act1`, {
      titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: '', descriptionEn: '',
      suggestedPrice: 5000, category: 'learn', repeatable: true, active: false, createdBy: 'p1', createdAt: new Date(),
    });
    await signInTestKid(code);
    renderHome();
    await screen.findByText(/Todavía no hay actividades/);
    expect(screen.getByRole('link', { name: 'Más ideas' })).toHaveAttribute('href', '/kid/ideas');
  });

  describe('5-8 mode', () => {
    async function seedExtra(): Promise<string> {
      const code = await seedAll(true, '5-8');
      await seedDoc(`families/${familyId}/activities/act3`, {
        titleEs: 'Pasea al perro', titleEn: 'Walk the dog', descriptionEs: '', descriptionEn: '',
        suggestedPrice: 3000, category: 'help', icon: 'dog',
        repeatable: true, active: true, createdBy: 'p1', createdAt: new Date(),
      });
      return code;
    }

    it('shows each activity with its picture, price, title and description, and says both', async () => {
      await signInTestKid(await seedExtra());
      renderHome();
      const tile = await screen.findByRole('link', { name: 'Lee un libro' });
      expect(tile).toHaveTextContent(/5[.,]?000/);
      expect(tile).toHaveTextContent('📚'); // no icon: pillar emoji (learn)
      expect(within(tile).getByRole('heading', { name: 'Lee un libro' })).toBeInTheDocument();
      expect(within(tile).getByText('Cuéntamelo')).toBeInTheDocument();
      expect(tile).toHaveAttribute('data-speak', 'Lee un libro. Cuéntamelo');
      const dog = screen.getByRole('link', { name: 'Pasea al perro' });
      expect(dog).toHaveTextContent('🐶');
      expect(dog).toHaveAttribute('data-speak', 'Pasea al perro'); // no description: the title alone
    });

    it('picture-only links also show their words', async () => {
      await signInTestKid(await seedExtra());
      renderHome();
      const cam = await screen.findByRole('link', { name: 'Muestra lo que hiciste' });
      expect(within(cam).getByText('Muestra lo que hiciste')).toBeInTheDocument();
      const avatar = screen.getByRole('link', { name: 'Elige tu personaje' });
      expect(within(avatar).getByText('Elige tu personaje')).toBeInTheDocument();
    });

    it('orders the tiles by pillar, then by price', async () => {
      const code = await seedExtra();
      await seedDoc(`families/${familyId}/activities/act4`, {
        titleEs: 'Sé valiente', titleEn: 'Be brave', descriptionEs: '', descriptionEn: '',
        suggestedPrice: 8000, category: 'courage', icon: 'lion',
        repeatable: true, active: true, createdBy: 'p1', createdAt: new Date(),
      });
      await signInTestKid(code);
      renderHome();
      await screen.findByRole('link', { name: 'Sé valiente' });
      const tiles = screen.getAllByRole('link')
        .map((l) => l.getAttribute('aria-label'))
        .filter((n) => n !== 'Muestra lo que hiciste' && n !== 'Elige tu personaje' && n !== 'Más ideas');
      // learn, courage, ideas, help — the order the new-invoice pillars use
      expect(tiles).toEqual(['Lee un libro', 'Sé valiente', 'Pasea al perro']);
    });

    it('greets by first name and says the balance in the card’s name', async () => {
      await signInTestKid(await seedExtra());
      renderHome();
      expect(await screen.findByRole('heading', { name: 'Hola, Mia' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: /Tienes para gastar.*7[.,]000/ }))
        .toBeInTheDocument());
    });

    it('the kid picks a character, which then shows on the home screen', async () => {
      await signInTestKid(await seedExtra());
      render(
        <MemoryRouter initialEntries={['/kid/avatar']}>
          <KidSessionProvider>
            <Routes>
              <Route path="/kid/avatar" element={<KidAvatar />} />
              <Route path="/kid" element={<KidHome />} />
            </Routes>
          </KidSessionProvider>
        </MemoryRouter>,
      );
      await userEvent.click(await screen.findByRole('button', { name: 'Tiranosaurio' }));
      // saved to the kid's own doc, then back home wearing it
      const link = await screen.findByRole('link', { name: /cambiar mi personaje/i }, { timeout: 5000 });
      expect(link).toHaveTextContent('🦖');
      expect(link).toHaveAttribute('href', '/kid/avatar');
    });

    it('offers ✨ Más ideas with its words under the picture', async () => {
      await signInTestKid(await seedAll(true, '5-8', 7000, true));
      renderHome();
      const more = await screen.findByRole('link', { name: 'Más ideas' });
      expect(more).toHaveTextContent('✨');
      expect(within(more).getByText('Más ideas')).toBeInTheDocument();
      expect(more).toHaveAttribute('href', '/kid/ideas');
    });

    it('a zero balance says how to earn', async () => {
      await signInTestKid(await seedAll(true, '5-8', 0));
      renderHome();
      expect(await screen.findByText(/haz una actividad para ganar/i)).toBeInTheDocument();
    });

    it('has a big camera link to /kid/new', async () => {
      await signInTestKid(await seedExtra());
      renderHome();
      const cam = await screen.findByRole('link', { name: 'Muestra lo que hiciste' });
      expect(cam).toHaveTextContent('📷');
      expect(cam.getAttribute('href')).toBe('/kid/new');
    });

    it('narrates the welcome once, and the balance when tapped', async () => {
      await signInTestKid(await seedExtra());
      renderHome();
      await waitFor(() => expect(play).toHaveBeenCalledWith(['/voice/es/home_welcome.mp3']));
      await screen.findByTestId('spendable');
      await new Promise((r) => setTimeout(r, 50));
      expect(play).toHaveBeenCalledTimes(1);
      play.mockClear();
      const clips = amountClips(7000, 'COP', 'es')!;
      fireEvent.click(screen.getByRole('button', { name: /Tienes para gastar/ }));
      await waitFor(() => expect(play).toHaveBeenCalledWith(
        ['home_balance_lead', ...clips].map((id) => `/voice/es/${id}.mp3`)));
    });

    it('falls back to cheer_generic when the amount cannot be said whole', async () => {
      await signInTestKid(await seedAll(true, '5-8', 99_999_999_999));
      renderHome();
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1)); // welcome
      play.mockClear();
      fireEvent.click(await screen.findByRole('button', { name: /Tienes para gastar/ }));
      await waitFor(() => expect(play).toHaveBeenCalledWith(['/voice/es/cheer_generic.mp3']));
    });

    it('an unknown icon id shows the pillar icon', async () => {
      const code = await seedAll(true, '5-8');
      await seedDoc(`families/${familyId}/activities/act4`, {
        titleEs: 'Rara', titleEn: 'Odd', descriptionEs: '', descriptionEn: '',
        suggestedPrice: 1000, category: 'courage', icon: 'nope',
        repeatable: true, active: true, createdBy: 'p1', createdAt: new Date(),
      });
      await signInTestKid(code);
      renderHome();
      expect(await screen.findByRole('link', { name: 'Rara' })).toHaveTextContent('🦁');
    });

    it('has a tappable pig at the top that repeats the welcome', async () => {
      await signInTestKid(await seedAll(true, '5-8'));
      renderHome();
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
      play.mockClear();
      fireEvent.click(await screen.findByRole('button', { name: 'Cerdito: repítelo' }));
      await waitFor(() => expect(play).toHaveBeenCalledWith(['/voice/es/home_welcome.mp3']));
    });
  });
});
