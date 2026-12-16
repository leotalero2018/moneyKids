import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import {
  collection, disableNetwork, doc, enableNetwork, getDocFromServer, getDocsFromServer, writeBatch,
} from 'firebase/firestore';
import { auth, db, parentFb } from '../firebase.js';
import { callables } from '../lib/callables.js';
import { initI18n } from '../i18n/index.js';
import { resetActions } from '../lib/actionLoader.js';
import { parseAmountInput } from '../lib/amountInput.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { Activities } from './Activities.js';
import { Ideas } from './Ideas.js';

const familyId = 'famIdeasParent';

const idea = (n: number) => ({
  titleEs: `Planta una semilla ${n}`, titleEn: `Plant a seed ${n}`,
  descriptionEs: 'Riégala cada día.', descriptionEn: 'Water it every day.',
  category: 'learn', icon: 'plant', suggestedPrice: 5000,
});

async function seedRequest(id: string, n: number, extra: Record<string, string | null> = {}) {
  await seedDoc(`families/${familyId}/activityRequests/${id}`, {
    kidId: 'k1', searchId: `s${n}`, index: 0, idea: idea(n), status: 'pending',
    createdAt: new Date(Date.now() - n * 1000), decidedBy: null, decidedAt: null, activityId: null,
    ...extra,
  });
}

const requestDoc = (id: string) => getDocFromServer(doc(db, `families/${familyId}/activityRequests/${id}`));

// a callable's first call can wait for the functions emulator to warm up
const SLOW = { timeout: 10_000 };

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { vi.restoreAllMocks(); });

beforeEach(async () => {
  resetActions();
  await clearFirestoreData();
  await signInTestParent('ideasparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
  });
});

function renderIdeas() {
  return render(
    <SessionProvider><MemoryRouter initialEntries={['/ideas']}><Ideas /></MemoryRouter></SessionProvider>,
  );
}

describe('Ideas (parent)', () => {
  it('shows each pending request with the kid, the idea and the suggested price', async () => {
    await seedRequest('r1', 1);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    expect(card).toHaveTextContent('Mia');
    expect(within(card).getByLabelText(/título/i)).toHaveValue('Planta una semilla 1');
    expect(within(card).getByLabelText(/descripción/i)).toHaveValue('Riégala cada día.');
    expect(within(card).getByLabelText(/categoría/i)).toHaveValue('learn');
    expect(within(card).getByRole('radio', { name: 'Planta' })).toBeChecked();
    expect(within(card).getByLabelText(/precio/i)).toHaveValue('5000');
  });

  it('approving with a changed price creates an activity visible in Activities with that price', async () => {
    await seedRequest('r1', 1);
    const view = renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    const price = within(card).getByLabelText(/precio/i);
    await userEvent.clear(price);
    await userEvent.type(price, '7000');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));

    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('approved'), SLOW);
    const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
    expect(activities.size).toBe(1);
    const act = activities.docs[0]!;
    expect(act.get('suggestedPrice')).toBe(parseAmountInput('7000', 'COP'));
    // only the price was changed, so the model's English text is kept
    expect(act.get('titleEn')).toBe('Plant a seed 1');
    expect(act.get('titleEs')).toBe('Planta una semilla 1');
    expect(act.get('icon')).toBe('plant');
    await waitFor(() => expect(screen.queryByRole('group', { name: /Planta una semilla 1/ })).toBeNull());
    expect(screen.getByRole('status')).toHaveTextContent(/Planta una semilla 1/);

    view.unmount();
    render(<SessionProvider><Activities /></SessionProvider>);
    const created = await screen.findByRole('group', { name: 'Planta una semilla 1' });
    await waitFor(() => expect(created).toHaveTextContent(/7[.,]?000/));
  });

  it('an edited title and pillar go with the approval', async () => {
    await seedRequest('r1', 1);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    const title = within(card).getByLabelText(/título/i);
    await userEvent.clear(title);
    await userEvent.type(title, 'Cuida la mata');
    await userEvent.selectOptions(within(card).getByLabelText(/categoría/i), 'help');
    await userEvent.click(within(card).getByRole('radio', { name: 'Ayudar' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('approved'), SLOW);
    const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
    expect(act.get('titleEs')).toBe('Cuida la mata');
    expect(act.get('titleEn')).toBe('Cuida la mata');
    expect(act.get('category')).toBe('help');
    expect(act.get('icon')).toBe('helping');
    expect(act.get('suggestedPrice')).toBe(5000);
  });

  it('a bad price is caught before anything is sent', async () => {
    await seedRequest('r1', 1);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    await userEvent.clear(within(card).getByLabelText(/precio/i));
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(/precio mayor que 0/i);
    expect((await requestDoc('r1')).get('status')).toBe('pending');
  });

  it('rejecting removes the request from pending and lists it as decided', async () => {
    await seedRequest('r1', 1);
    await seedRequest('r2', 2);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    await userEvent.click(within(card).getByRole('button', { name: 'Rechazar' }));
    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('declined'), SLOW);
    await waitFor(() => expect(screen.queryByRole('group', { name: /Planta una semilla 1/ })).toBeNull());
    expect(screen.getByRole('group', { name: /Planta una semilla 2/ })).toBeInTheDocument();
    const history = screen.getByRole('list', { name: /ya decididas/i });
    await waitFor(() => expect(history).toHaveTextContent(/Planta una semilla 1/));
    expect(history).toHaveTextContent(/rechazada/i);
    expect((await getDocsFromServer(collection(db, `families/${familyId}/activities`))).size).toBe(0);
  });

  it('two parents: the second approve says another adult already decided', async () => {
    await seedRequest('r1', 1);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    // freeze this parent's view, as if the other adult's decision had not
    // reached this phone yet; callables still go through
    await disableNetwork(db);
    try {
      await seedRequest('r1', 1, { status: 'approved', decidedBy: 'otherParent', activityId: 'actOther' });
      await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
      expect(await within(card).findByRole('alert', {}, SLOW)).toHaveTextContent('Ya lo decidió otro adulto');
    } finally {
      await enableNetwork(db);
    }
    expect((await requestDoc('r1')).get('decidedBy')).toBe('otherParent');
    expect((await getDocsFromServer(collection(db, `families/${familyId}/activities`))).size).toBe(0);
  });

  it('says so when nothing is waiting', async () => {
    renderIdeas();
    expect(await screen.findByText(/no hay ideas esperando/i)).toBeInTheDocument();
  });
  it('Aprobar and Rechazar on one card are locked together: one decision is sent, no false error', async () => {
    await seedRequest('r1', 1);
    const target = callables(parentFb);
    const real = target.decideActivityRequest;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    // hold the first call open, so the second tap lands while it is in flight
    const spy = vi.spyOn(target, 'decideActivityRequest').mockImplementation(async (data) => {
      await gate;
      return real(data);
    });
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Rechazar' }));
    release();
    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('approved'), SLOW);
    await waitFor(() => expect(screen.queryByRole('group', { name: /Planta una semilla 1/ })).toBeNull());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an empty title or description is caught before anything is sent', async () => {
    await seedRequest('r1', 1);
    const spy = vi.spyOn(callables(parentFb), 'decideActivityRequest');
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    const title = within(card).getByLabelText(/título/i);
    await userEvent.clear(title);
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(/escribe un título/i);
    await userEvent.type(title, 'Otra');
    await userEvent.clear(within(card).getByLabelText(/descripción/i));
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(within(card).getByRole('alert')).toHaveTextContent(/escribe una descripción/i));
    expect(spy).not.toHaveBeenCalled();
    expect((await requestDoc('r1')).get('status')).toBe('pending');
  });

  it('history shows the approved activity under the title the parent gave it', async () => {
    await seedRequest('r1', 1);
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    const title = within(card).getByLabelText(/título/i);
    await userEvent.clear(title);
    await userEvent.type(title, 'Cuida la mata');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    const history = await screen.findByRole('list', { name: /ya decididas/i }, SLOW);
    await waitFor(() => expect(history).toHaveTextContent(/Cuida la mata/));
    expect(history).toHaveTextContent(/aprobada/i);
  });
});

describe('Ideas (parent), USD family', () => {
  beforeEach(async () => {
    await seedDoc(`families/${familyId}`, {
      name: 'T', language: 'es', currency: 'USD', createdBy: auth.currentUser!.uid, deductionRules: [],
    });
    await seedDoc(`families/${familyId}/activityRequests/r1`, {
      kidId: 'k1', searchId: 's1', index: 0, idea: { ...idea(1), suggestedPrice: 300 }, status: 'pending',
      createdAt: new Date(), decidedBy: null, decidedAt: null, activityId: null,
    });
  });

  it('a typed "4.50" is sent as 450 minor units', async () => {
    const spy = vi.spyOn(callables(parentFb), 'decideActivityRequest');
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    const price = within(card).getByLabelText(/precio/i);
    expect(price).toHaveValue('3');
    await userEvent.clear(price);
    await userEvent.type(price, '4.50');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('approved'), SLOW);
    expect(spy.mock.calls[0]![0]!.edits).toEqual({ price: 450 });
    const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
    expect(act.get('suggestedPrice')).toBe(450);
  });

  it('an untouched USD price is not sent as an edit', async () => {
    const spy = vi.spyOn(callables(parentFb), 'decideActivityRequest');
    renderIdeas();
    const card = await screen.findByRole('group', { name: /Planta una semilla 1/ });
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar' }));
    await waitFor(async () => expect((await requestDoc('r1')).get('status')).toBe('approved'), SLOW);
    expect(spy.mock.calls[0]![0]!.edits).toBeUndefined();
    const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
    expect(act.get('suggestedPrice')).toBe(300);
  });
});
