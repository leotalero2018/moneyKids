import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { doc, getDocFromServer, updateDoc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { VoiceProvider, type VoicePlayer } from '../../voice/VoiceContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { KidMap } from './KidMap.js';

// the real updateDoc, replaceable for one call: an offline save never settles
vi.mock('firebase/firestore', async (original) => {
  const real = await original<typeof import('firebase/firestore')>();
  return { ...real, updateDoc: vi.fn(real.updateDoc) };
});

// the real hook, replaceable for one test: a read that failed for good
vi.mock('../../hooks/useCollection.js', async (original) => {
  const real = await original<typeof import('../../hooks/useCollection.js')>();
  return { ...real, useCollection: vi.fn(real.useCollection) };
});

const familyId = 'famMap';
const KEY = `mk.map.${familyId}.k1`;
const CLIPS = ['map_hop', 'map_choose', 'map_chest_near', 'map_unlock', 'map_first'];

let store: Map<string, string>;
let scrollTo: ReturnType<typeof vi.fn>;
let unmount: () => void;
let play: ReturnType<typeof vi.fn<(urls: string[]) => Promise<void>>>;

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => {
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  store = new Map();
  play = vi.fn<(urls: string[]) => Promise<void>>(async () => {});
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
    String(input).endsWith('/voice/manifest.json')
      ? { ok: true, json: async () => Object.fromEntries(CLIPS.map((c) => [`es/${c}`, `voice/es/${c}.wav`])) }
      : realFetch(input, init)
  )));
});
afterEach(() => { vi.unstubAllGlobals(); });

interface Setup {
  steps?: number;
  /** what this phone last showed; leave out for a first opening */
  shown?: number;
  avatar?: string;
  mode?: '5-8' | '8-12' | '12-16';
  invoices?: { status: string; category?: string; activityId?: string; description?: string }[];
  /** id -> what differs from a repeatable 5000 activity */
  activities?: Record<string, { titleEs: string; category: string; descriptionEs?: string; repeatable?: boolean }>;
  /** how the kid got here */
  state?: unknown;
  /** a parent switched AI ideas on */
  ideas?: boolean;
}

const THREE: Setup['activities'] = {
  read: { titleEs: 'Lee un libro', category: 'learn', descriptionEs: 'Con un adulto' },
  cook: { titleEs: 'Cocina algo', category: 'help' },
  brave: { titleEs: 'Haz algo valiente', category: 'courage' },
};

async function openMap({ steps, shown, avatar, mode = '8-12', invoices = [], activities = {}, state, ideas }: Setup) {
  await signInTestParent('mapparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, ageModeOverride: mode, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
    ...(steps === undefined ? {} : { mapSteps: steps }), ...(avatar ? { avatar } : {}),
    ...(ideas ? { ideasEnabled: true } : {}),
  });
  for (const [i, inv] of invoices.entries()) {
    await seedDoc(`families/${familyId}/invoices/i${i}`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [], requestedAmount: 1000, eventCount: 1,
      createdAt: new Date(2026, 0, i + 1), ...inv,
    });
  }
  for (const [id, a] of Object.entries(activities)) {
    await seedDoc(`families/${familyId}/activities/${id}`, {
      titleEn: a.titleEs, descriptionEs: '', descriptionEn: '', suggestedPrice: 5000, icon: null,
      repeatable: true, active: true, createdBy: uid, createdAt: new Date(), ...a,
    });
  }
  if (shown !== undefined) store.set(KEY, JSON.stringify({ shown }));
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
  const player: VoicePlayer = { play, stop: vi.fn() };
  ({ unmount } = render(
    <MemoryRouter initialEntries={[{ pathname: '/kid/map', state }]}>
      <VoiceProvider player={player} manifestUrl="/voice/manifest.json">
        <KidSessionProvider><KidMap /></KidSessionProvider>
      </VoiceProvider>
    </MemoryRouter>,
  ));
  await screen.findByRole('heading', { name: 'Mi camino' });
}

const stops = (kind?: string) => screen.getAllByRole('listitem')
  .filter((li) => li.dataset.stop !== undefined && (!kind || li.dataset.kind === kind));
const stop = (n: number) => stops().find((li) => li.dataset.stop === String(n))!;
const avatar = () => screen.getByTestId('map-avatar');
const played = () => play.mock.calls.flatMap(([urls]) => urls);

describe('KidMap', () => {
  it('7 steps: 7 done stops, the avatar on stop 8, and how many are left', async () => {
    await openMap({ steps: 7, shown: 7, avatar: 'trex', invoices: [{ status: 'approved', category: 'courage' }] });
    expect(stops('done')).toHaveLength(7);
    expect(avatar()).toHaveAttribute('data-at', '8');
    expect(avatar()).toHaveTextContent('🦖');
    expect(screen.getByText('Faltan 3 pasos para el cofre')).toBeInTheDocument();
    await waitFor(() => expect(stop(1)).toHaveAttribute('data-pillar', 'courage'));
    expect(stop(2)).not.toHaveAttribute('data-pillar');
    expect(stop(10)).toHaveTextContent('🎁');
  });

  it('a sent invoice makes the next stop wait', async () => {
    await openMap({ steps: 7, shown: 7, invoices: [{ status: 'sent' }] });
    await waitFor(() => expect(stop(8)).toHaveAttribute('data-kind', 'waiting'));
    expect(stop(8)).toHaveTextContent('Esperando a un adulto');
    expect(stops('waiting')).toHaveLength(1);
    // the avatar covers that stop, so it carries the sign
    expect(avatar()).toHaveTextContent('⏳');
  });

  it('a kid doc without mapSteps and without an avatar: a fresh trail and a sparkle', async () => {
    await openMap({});
    expect(stops('done')).toHaveLength(0);
    expect(avatar()).toHaveAttribute('data-at', '1');
    expect(avatar()).toHaveTextContent('✨');
    expect(screen.getByText('Faltan 5 pasos para el cofre')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('first opening with 12 steps: the party offers both earned avatars, once', async () => {
    await openMap({ steps: 12 });
    const party = screen.getByRole('dialog', { name: '¡Mira todo lo que ya ganaste!' });
    expect(within(party).getByRole('button', { name: 'Ponérmelo: Robot' })).toBeInTheDocument();
    expect(within(party).getByRole('button', { name: 'Ponérmelo: Pavo real' })).toBeInTheDocument();
    await userEvent.click(within(party).getByRole('button', { name: 'Seguir' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.get(KEY)).toBe('{"shown":12}');
  });

  it('first opening with 3 steps is a short welcome', async () => {
    await openMap({ steps: 3 });
    const party = screen.getByRole('dialog', { name: /Este es tu camino/ });
    expect(within(party).queryByRole('button', { name: /Ponérmelo/ })).toBeNull();
  });

  it('a new step hops onto the next stop and opens the chest', async () => {
    await openMap({ steps: 5, shown: 4 });
    expect(avatar()).toHaveAttribute('data-at', '5');
    const party = await screen.findByRole('dialog', { name: '¡Tienes un nuevo amigo!' }, { timeout: 3000 });
    expect(avatar()).toHaveAttribute('data-at', '6');
    await userEvent.click(within(party).getByRole('button', { name: 'Ponérmelo: Robot' }));
    await waitFor(async () => expect(
      (await getDocFromServer(doc(kidBundle().db, `families/${familyId}/kids/k1`))).get('avatar')).toBe('robot'));
    expect(avatar()).toHaveClass('avatar-earned');
  });

  it('"Ponérmelo" closes at once, even when the save never gets an answer', async () => {
    vi.mocked(updateDoc).mockImplementationOnce(() => new Promise(() => {}));
    await openMap({ steps: 5 });
    await userEvent.click(screen.getByRole('button', { name: 'Ponérmelo: Robot' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(store.get(KEY)).toBe('{"shown":5}');
  });

  it('if saving the avatar fails, the map says so', async () => {
    vi.mocked(updateDoc).mockRejectedValueOnce(new Error('denied'));
    await openMap({ steps: 5 });
    await userEvent.click(screen.getByRole('button', { name: 'Ponérmelo: Robot' }));
    // in the card that stays in sight, not above a trail scrolled far down
    const card = screen.getByRole('heading', { name: 'Mi camino' }).parentElement!;
    expect(await within(card).findByRole('alert')).toBeInTheDocument();
  });

  it('a chest past the last avatar celebrates without one', async () => {
    await openMap({ steps: 65, shown: 64 });
    const party = await screen.findByRole('dialog', { name: '¡Abriste otro cofre!' }, { timeout: 3000 });
    expect(within(party).queryByRole('button', { name: /Ponérmelo/ })).toBeNull();
  });

  it('5-8: the pig says by itself that the chest is near', async () => {
    await openMap({ steps: 3, shown: 3, mode: '5-8' });
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_chest_near.wav']));
  });

  it('5-8: the pig says the party line', async () => {
    await openMap({ steps: 12, mode: '5-8' });
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_first.wav']));
  });

  it('5-8: reaching a chest, the pig says only that, uninterrupted', async () => {
    await openMap({ steps: 5, shown: 4, mode: '5-8' });
    await screen.findByRole('dialog', {}, { timeout: 3000 });
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_unlock.wav']));
  });

  it('5-8: past the last avatar the pig does not announce a new friend', async () => {
    await openMap({ steps: 65, shown: 64, mode: '5-8' });
    await screen.findByRole('dialog', {}, { timeout: 3000 });
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_hop.wav']));
  });

  it('8-12: tapping the party pig says the party line', async () => {
    await openMap({ steps: 12 });
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerdito: repítelo' }));
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_first.wav']));
  });

  it('leaving the map takes the next screen back to its top', async () => {
    await openMap({ steps: 7, shown: 7 });
    expect(scrollTo).not.toHaveBeenCalled();
    unmount();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('8-12: silent until the pig is tapped', async () => {
    await openMap({ steps: 7, shown: 7 });
    await new Promise((r) => setTimeout(r, 100));
    expect(play).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /cerdito|repetir|otra vez/i }));
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_hop.wav']));
  });

  it('12-16: levels instead of chests, no pig, nothing spoken', async () => {
    await openMap({ steps: 5, shown: 4, mode: '12-16' });
    expect(stop(5)).toHaveTextContent('Nivel 2');
    expect(stop(10)).toHaveTextContent('Nivel 3');
    const party = await screen.findByRole('dialog', { name: '¡Subiste de nivel!' }, { timeout: 3000 });
    expect(within(party).getByRole('button', { name: 'Ponérmelo: Robot' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('🎁');
    expect(screen.queryByRole('img', { name: /cerdito/i })).toBeNull();
    await userEvent.click(within(party).getByRole('button', { name: 'Seguir' }));
    expect(screen.getByText('Faltan 5 pasos para el nivel 3')).toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
  });

  it('reduced motion: no hop, the party is there at once', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'), addEventListener: () => {}, removeEventListener: () => {},
    }));
    await openMap({ steps: 5, shown: 4 });
    expect(avatar()).toHaveAttribute('data-at', '6');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('choosing a path on the map', () => {
  const fork = () => screen.findByRole('list', { name: 'Elige tu camino' });
  const noFork = () => expect(screen.queryByRole('list', { name: 'Elige tu camino' })).toBeNull();
  const links = async () => within(await fork()).getAllByRole('link');

  it('offers three activities, one from Aprender, each leading to its own screen', async () => {
    await openMap({ steps: 2, shown: 2, activities: { ...THREE, cook2: { titleEs: 'Lava', category: 'help' } } });
    const all = await links();
    expect(all.map((a) => a.getAttribute('href'))).toEqual([
      '/kid/new?activity=read&from=map', '/kid/new?activity=brave&from=map', '/kid/new?activity=cook&from=map',
    ]);
    expect(all[0]).toHaveTextContent('Lee un libro');
    expect(all[0]).toHaveTextContent(/5[.,]000/);
    expect(all[0]).toHaveAttribute('data-speak', 'Lee un libro. Con un adulto');
    expect(all[0]).toHaveAttribute('data-pillar', 'learn');
  });

  it('a returned invoice comes first, marked, and opens that invoice', async () => {
    await openMap({ steps: 2, shown: 2, activities: THREE, invoices: [{ status: 'returned', activityId: 'cook' }] });
    const all = await links();
    expect(all).toHaveLength(3);
    expect(all[0]).toHaveAttribute('href', '/kid/invoice/i0?from=map');
    expect(all[0]).toHaveTextContent('Termina: Cocina algo');
    expect(all[0]).toHaveTextContent('Te la devolvieron');
    expect(all[0]).toHaveTextContent('✏️');
    expect(all[0]).toHaveAttribute('data-speak', 'Termina: Cocina algo. Te la devolvieron');
    expect(all[1]).toHaveAttribute('href', '/kid/new?activity=read&from=map');
  });

  it('an unfinished free-form invoice is named by its description', async () => {
    await openMap({ steps: 2, shown: 2, invoices: [{ status: 'draft', description: 'Ordené mi cuarto' }] });
    const all = await links();
    expect(all[0]).toHaveTextContent('Termina: Ordené mi cuarto');
    expect(all[0]).toHaveTextContent('Falta enviarla');
  });

  it('while one waits for a parent, the paths are still there', async () => {
    await openMap({ steps: 2, shown: 2, activities: THREE, invoices: [{ status: 'sent', activityId: 'read' }] });
    expect(await links()).toHaveLength(3);
    expect(avatar()).toHaveTextContent('⏳');
  });

  it('no paths during hops or a party; they appear after', async () => {
    await openMap({ steps: 6, shown: 1, activities: THREE });
    const seen: boolean[] = [];
    const party = await waitFor(() => {
      seen.push(screen.queryByRole('list', { name: 'Elige tu camino' }) !== null);
      return screen.getByRole('dialog');
    }, { timeout: 6000 });
    expect(seen.length).toBeGreaterThan(10);
    expect(seen).not.toContain(true);
    noFork();
    await userEvent.click(within(party).getByRole('button', { name: 'Seguir' }));
    expect(await links()).toHaveLength(3);
  }, 15000);

  it('no activities: one path, for something else', async () => {
    await openMap({ steps: 2, shown: 2 });
    const all = await links();
    expect(all).toHaveLength(1);
    expect(all[0]).toHaveTextContent('📷');
    expect(all[0]).toHaveTextContent('Hice otra cosa');
    expect(all[0]).toHaveAttribute('href', '/kid/new?from=map');
  });

  it('when the activities cannot be read, says so instead of looking empty', async () => {
    const real = vi.mocked(useCollection).getMockImplementation()!;
    vi.mocked(useCollection).mockImplementation(((q: never, o: never) => (
      JSON.stringify(q).includes('activities')
        ? { docs: [], loading: false, error: new Error('denied'), fromCache: false }
        : real(q, o))) as typeof useCollection);
    try {
      await openMap({ steps: 2, shown: 2 });
      const card = screen.getByRole('heading', { name: 'Mi camino' }).parentElement!;
      expect(await within(card).findByRole('alert')).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 300));
      noFork();
    } finally { vi.mocked(useCollection).mockImplementation(real); }
  });

  it('never flashes "something else" before the activities have loaded', async () => {
    const flashes: string[] = [];
    const watch = new MutationObserver(() => {
      if (document.body.textContent?.includes('Hice otra cosa')) flashes.push('flash');
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await openMap({ steps: 2, shown: 2, activities: THREE });
    expect(await links()).toHaveLength(3);
    watch.disconnect();
    expect(flashes).toEqual([]);
  });

  it('5-8: the pig asks which path', async () => {
    await openMap({ steps: 1, shown: 1, mode: '5-8', activities: THREE });
    await fork();
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_choose.wav']));
  });

  it('5-8: near a chest, the pig says that instead', async () => {
    await openMap({ steps: 3, shown: 3, mode: '5-8', activities: THREE });
    await fork();
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_chest_near.wav']));
  });

  it('5-8: back from sending, the pig lets "sent" finish', async () => {
    await openMap({ steps: 1, shown: 1, mode: '5-8', activities: THREE, state: { justSent: true } });
    await fork();
    await new Promise((r) => setTimeout(r, 200));
    expect(play).not.toHaveBeenCalled();
  });

  it('5-8: back from sending, a party is still announced', async () => {
    await openMap({ steps: 12, mode: '5-8', state: { justSent: true } });
    await waitFor(() => expect(played()).toEqual(['/voice/es/map_first.wav']));
  });

  it('12-16: the same paths, no pig', async () => {
    await openMap({ steps: 2, shown: 2, mode: '12-16', activities: THREE });
    expect(await links()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /cerdito/i })).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });
});

describe('Ver más', () => {
  const openMore = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Ver más' }));
    return screen.getByRole('dialog', { name: 'Ver más' });
  };

  it('lists every activity Inicio offers, and something else, all leading back here', async () => {
    await openMap({
      steps: 2, shown: 2, ideas: true, invoices: [{ status: 'approved', activityId: 'once' }],
      activities: {
        ...THREE, idea: { titleEs: 'Inventa algo', category: 'ideas' },
        once: { titleEs: 'Solo una vez', category: 'learn', repeatable: false },
      },
    });
    const all = within(await openMore()).getAllByRole('link');
    expect(all.map((a) => a.getAttribute('href'))).toEqual([
      '/kid/new?activity=read&from=map', '/kid/new?activity=brave&from=map', '/kid/new?activity=idea&from=map',
      '/kid/new?activity=cook&from=map', '/kid/new?from=map', '/kid/ideas',
    ]);
    expect(all[0]).toHaveAttribute('data-speak', 'Lee un libro. Con un adulto');
    expect(all[4]).toHaveTextContent('Hice otra cosa');
    expect(all[5]).toHaveAccessibleName('Más ideas');
    expect(all[5]).toHaveTextContent('✨');
    expect(screen.queryByText('Solo una vez')).toBeNull();
  });

  it('has no ✨ Más ideas while a parent has not turned ideas on', async () => {
    await openMap({ steps: 2, shown: 2, activities: THREE });
    const all = within(await openMore()).getAllByRole('link');
    expect(all.map((a) => a.getAttribute('href'))).not.toContain('/kid/ideas');
    expect(within(screen.getByRole('dialog')).queryByRole('link', { name: 'Más ideas' })).toBeNull();
  });

  it('closes with its button and with Escape, back on the button that opened it', async () => {
    await openMap({ steps: 2, shown: 2, activities: THREE });
    await userEvent.click(within(await openMore()).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver más' })).toHaveFocus();
    await openMore();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not offered when something else is the only path', async () => {
    await openMap({ steps: 2, shown: 2 });
    await screen.findByText('Hice otra cosa');
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
  });
});
