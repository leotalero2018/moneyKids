import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { collection, doc, getDocsFromServer, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { IDEAS_CONSENT_VERSION, STARTER_CATALOG } from '@money-kids/shared';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { resetActions } from '../../lib/actionLoader.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { KidIdeas } from './KidIdeas.js';

// lets one test see the kid's request list fail to load
const f = vi.hoisted(() => ({ requestsFail: false }));
vi.mock('../../hooks/useCollection.js', async (orig) => {
  const actual = await orig<typeof import('../../hooks/useCollection.js')>();
  return {
    ...actual,
    useCollection: ((...a: Parameters<typeof actual.useCollection>) => {
      const state = actual.useCollection(...a);
      return f.requestsFail ? { ...state, error: new Error('permission-denied') } : state;
    }) as typeof actual.useCollection,
  };
});

const familyId = 'famKidIdeas';
// what the emulator's fake model returns for the learn pillar
const LEARN = [
  'Aprende tres palabras nuevas', 'Mapa de tu barrio', 'Cuenta las estrellas del cuento', 'Experimento con agua',
];

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => {
  f.requestsFail = false;
  resetActions(); await clearFirestoreData(); await signOut(kidBundle().auth);
});

async function setup({ consent = true, ownsStarters = false }: { consent?: boolean; ownsStarters?: boolean } = {}) {
  await signInTestParent('ideaskidparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await setDoc(doc(parentFb.db, `families/${familyId}/activities/act1`), {
    titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: '', descriptionEn: '',
    suggestedPrice: 5000, category: 'learn', repeatable: true, active: true,
    createdBy: uid, createdAt: serverTimestamp(),
  });
  if (ownsStarters) {
    for (const [n, e] of STARTER_CATALOG.entries()) {
      await setDoc(doc(parentFb.db, `families/${familyId}/activities/s${n}`), {
        titleEs: e.titleEs, titleEn: e.titleEn, descriptionEs: e.descriptionEs, descriptionEn: e.descriptionEn,
        suggestedPrice: 5000, category: e.category, icon: e.icon, repeatable: true, active: true,
        createdBy: uid, createdAt: serverTimestamp(),
      });
    }
  }
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, ageModeOverride: '8-12', deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
    ...(consent
      ? { ideasEnabled: true, ideasConsent: { byUid: uid, at: new Date(), textVersion: IDEAS_CONSENT_VERSION } }
      : {}),
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
  render(
    <MemoryRouter initialEntries={['/kid/ideas']}>
      <KidSessionProvider><KidIdeas /></KidSessionProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: /Más ideas/ });
}

// a callable's first call can wait for the functions emulator to warm up
const SLOW = { timeout: 10_000 };

const cards = () => screen.getAllByTestId('idea');
const card = (title: string) => {
  const found = cards().find((c) => within(c).queryByRole('heading', { name: title }));
  if (!found) throw new Error(`no card ${title}`);
  return found;
};

async function requestDocs() {
  return getDocsFromServer(collection(parentFb.db, `families/${familyId}/activityRequests`));
}

describe('KidIdeas', () => {
  it('tapping a pillar shows its ideas with picture, words and a rough price', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    expect(cards().map((c) => within(c).getByRole('heading').textContent)).toEqual(LEARN);
    const first = card(LEARN[0]!);
    expect(first).toHaveTextContent('📚');
    expect(first).toHaveTextContent('Aprende tres palabras nuevas, en casa y con calma.');
    expect(first).toHaveTextContent(/~\s*\$\s?5[.,]?000/);
    expect(within(first).getByRole('button', { name: 'Pedir esta actividad' })).toBeEnabled();
  });

  it('the topic box takes at most 60 characters', async () => {
    await setup();
    expect(screen.getByRole('textbox', { name: /Sobre qué/ })).toHaveAttribute('maxLength', '60');
  });

  it('asking for an idea shows it waiting for a parent and saves the request', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    await userEvent.click(within(card(LEARN[1]!)).getByRole('button', { name: 'Pedir esta actividad' }));
    await waitFor(() => expect(card(LEARN[1]!)).toHaveTextContent('⏳ Esperando a mamá o papá'), SLOW);
    expect(within(card(LEARN[1]!)).queryByRole('button', { name: 'Pedir esta actividad' })).toBeNull();
    const snap = await requestDocs();
    expect(snap.docs).toHaveLength(1);
    expect(snap.docs[0]!.id).toMatch(/_1$/);
    expect(snap.docs[0]!.get('kidId')).toBe('k1');
    expect(snap.docs[0]!.get('status')).toBe('pending');
    // and it is listed under the kid's requests
    const mine = await screen.findByRole('region', { name: 'Mis pedidos' });
    await waitFor(() => expect(within(mine).getByText(LEARN[1]!)).toBeInTheDocument());
    expect(within(mine).getByText('⏳ Esperando a mamá o papá')).toBeInTheDocument();
  });

  it('an idea already asked for is not offered again', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    await userEvent.click(within(card(LEARN[0]!)).getByRole('button', { name: 'Pedir esta actividad' }));
    await waitFor(() => expect(card(LEARN[0]!)).toHaveTextContent('⏳'), SLOW);
    await userEvent.click(screen.getByRole('button', { name: 'Otras ideas' }));
    // a fresh search: the waiting idea is not among the new cards
    await waitFor(() => expect(cards()).toHaveLength(3), SLOW);
    expect(cards().some((c) => c.textContent?.includes(LEARN[0]!))).toBe(false);
    for (const c of cards()) {
      expect(within(c).getByRole('button', { name: 'Pedir esta actividad' })).toBeEnabled();
    }
    expect((await requestDocs()).docs).toHaveLength(1);
  });

  it('a topic the checker rejects says to try another idea', async () => {
    await setup();
    await userEvent.type(screen.getByRole('textbox', { name: /Sobre qué/ }), 'bloquear');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar ideas' }));
    expect(await screen.findByText('Probemos con otra idea', {}, SLOW)).toBeInTheDocument();
    expect(screen.queryAllByTestId('idea')).toHaveLength(0);
  });

  it('without the parent switching ideas on, the kid sees starter ideas with a note', async () => {
    await setup({ consent: false });
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    expect(await screen.findByText('Estas son ideas para empezar', {}, SLOW)).toBeInTheDocument();
    expect(cards().length).toBeGreaterThanOrEqual(3);
    // starter ideas, not the fake model's
    expect(cards().some((c) => LEARN.some((title) => c.textContent?.includes(title)))).toBe(false);
    // and they can still be asked for
    await userEvent.click(within(cards()[0]!).getByRole('button', { name: 'Pedir esta actividad' }));
    await waitFor(() => expect(cards()[0]).toHaveTextContent('⏳ Esperando a mamá o papá'), SLOW);
  });

  it('a refused request shows its reason inside the tapped card', async () => {
    await setup();
    for (const n of [1, 2, 3]) {
      await seedDoc(`families/${familyId}/activityRequests/old_${n}`, {
        kidId: 'k1', searchId: 'old', index: n, status: 'pending',
        idea: {
          titleEs: `Pedido ${n}`, titleEn: `Request ${n}`, descriptionEs: 'd', descriptionEn: 'd',
          category: 'help', icon: 'broom', suggestedPrice: 5000,
        },
      });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    const last = card(LEARN[3]!);
    await userEvent.click(within(last).getByRole('button', { name: 'Pedir esta actividad' }));
    await waitFor(
      () => expect(within(card(LEARN[3]!)).getByRole('alert')).toHaveTextContent('Ya tienes 3 ideas esperando a mamá o papá'),
      SLOW,
    );
    // the other cards say nothing
    for (const title of LEARN.slice(0, 3)) expect(within(card(title)).queryByRole('alert')).toBeNull();
  });

  it('an idea someone already asked for loses its button and says so', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    const searches = await getDocsFromServer(collection(parentFb.db, `families/${familyId}/ideaSearches`));
    // a request this kid cannot see holds the same id: the server says already-exists
    await seedDoc(`families/${familyId}/activityRequests/${searches.docs[0]!.id}_2`, {
      kidId: 'k2', searchId: searches.docs[0]!.id, index: 2, status: 'declined',
      idea: {
        titleEs: LEARN[2]!, titleEn: 'x', descriptionEs: 'd', descriptionEn: 'd',
        category: 'learn', icon: 'book', suggestedPrice: 5000,
      },
    });
    await userEvent.click(within(card(LEARN[2]!)).getByRole('button', { name: 'Pedir esta actividad' }));
    await waitFor(() => expect(within(card(LEARN[2]!)).getByRole('alert')).toHaveTextContent('Ya pediste esta idea'), SLOW);
    expect(within(card(LEARN[2]!)).queryByRole('button', { name: 'Pedir esta actividad' })).toBeNull();
    expect(within(card(LEARN[0]!)).getByRole('button', { name: 'Pedir esta actividad' })).toBeEnabled();
  });

  it('"Otras ideas" waits while a request is on its way', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Aprender' }));
    await waitFor(() => expect(cards()).toHaveLength(4), SLOW);
    await userEvent.click(within(card(LEARN[0]!)).getByRole('button', { name: 'Pedir esta actividad' }));
    expect(screen.getByRole('button', { name: 'Otras ideas' })).toBeDisabled();
    await waitFor(() => expect(card(LEARN[0]!)).toHaveTextContent('⏳'), SLOW);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Otras ideas' })).toBeEnabled());
  });

  it('when ideas are unavailable and none are left, it says to try later (no starter note)', async () => {
    await setup({ ownsStarters: true });
    await userEvent.type(screen.getByRole('textbox', { name: /Sobre qué/ }), 'fallar');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar ideas' }));
    expect(
      await screen.findByText('Las ideas no están disponibles ahora. Intenta más tarde.', {}, SLOW),
    ).toBeInTheDocument();
    expect(screen.queryAllByTestId('idea')).toHaveLength(0);
    expect(screen.queryByText('Estas son ideas para empezar')).toBeNull();
    expect(screen.queryByText(/Ya tienes todas estas ideas/)).toBeNull();
  });

  it('a request list that fails to load says so under "Mis pedidos"', async () => {
    f.requestsFail = true;
    await setup();
    const mine = await screen.findByRole('region', { name: 'Mis pedidos' });
    expect(within(mine).getByRole('alert')).toBeInTheDocument();
  });
});
