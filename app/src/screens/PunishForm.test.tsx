import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { collection, doc, getDocFromServer, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { auth, db, parentFb } from '../firebase.js';
import { callables } from '../lib/callables.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { Progress } from './Progress.js';

const familyId = 'famPunish';
const kid = { name: 'Mia', birthYear: 2016, deductionsEnabled: true, spendableBalance: 7000, savingsBalance: 2000 };
const seedKid = (over: object = {}) => seedDoc(`families/${familyId}/kids/k1`, { ...kid, ...over });
const spendable = async () => (await getDocFromServer(doc(db, `families/${familyId}/kids/k1`))).get('spendableBalance');
const entries = async () => (await getDocsFromServer(collection(db, `families/${familyId}/ledger`))).docs;

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { vi.restoreAllMocks(); });
beforeEach(async () => {
  await clearFirestoreData();
  await signInTestParent('punishparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedKid();
});

async function openForm() {
  cleanup();
  render(<MemoryRouter><SessionProvider><Progress /></SessionProvider></MemoryRouter>);
  return within(await screen.findByRole('group', { name: 'Quitar dinero' }));
}
type Form = Awaited<ReturnType<typeof openForm>>;

async function fill(form: Form, over: { reason?: RegExp | null; amount?: string; note?: string } = {}) {
  const { reason = /Pegó/, amount = '2000', note } = over;
  if (reason) await userEvent.click(form.getByRole('radio', { name: reason }));
  const box = form.getByLabelText(/cuánto/i);
  await userEvent.clear(box);
  await userEvent.type(box, amount);
  if (note) await userEvent.type(form.getByLabelText(/nota para|cuéntale/i), note);
}
const submit = (form: Form) => userEvent.click(form.getByRole('button', { name: 'Quitar dinero' }));
const confirm = (form: Form) => userEvent.click(form.getByRole('button', { name: 'Sí, quitar' }));

describe('PunishForm', () => {
  it('asks with the result in numbers, takes the money, then clears', async () => {
    const form = await openForm();
    await fill(form, { note: 'Pídele perdón' });
    await submit(form);
    expect(form.getByText(/¿Quitar \$\s*2\.000 a Mia\? Pasará de \$\s*7\.000 a \$\s*5\.000\./)).toBeInTheDocument();
    expect(await spendable()).toBe(7000);
    await confirm(form);
    await waitFor(async () => expect(await spendable()).toBe(5000), { timeout: 5000 });
    const [entry] = await entries();
    expect(entry!.data()).toMatchObject({ type: 'punishment', reason: 'hit', amount: 2000, note: 'Pídele perdón' });
    await waitFor(() => expect(form.getByLabelText(/cuánto/i)).toHaveValue(''));
    expect(form.getByRole('radio', { name: /Pegó/ })).not.toBeChecked();
    expect(form.getByLabelText(/nota para/i)).toHaveValue('');
  });

  it('cancelling takes nothing and keeps what was typed', async () => {
    const form = await openForm();
    await fill(form);
    await submit(form);
    await userEvent.click(form.getByRole('button', { name: 'Cancelar' }));
    expect(form.getByLabelText(/cuánto/i)).toHaveValue('2000');
    expect(form.getByRole('radio', { name: /Pegó/ })).toBeChecked();
    expect(await entries()).toHaveLength(0);
  });

  it.each([
    ['no reason', { reason: null }, 'Elige qué pasó.'],
    ['other without words', { reason: /Otro/, note: '   ' }, 'Escribe qué pasó.'],
    ['not a number', { amount: 'abc' }, 'Escribe un monto válido.'],
    ['nothing', { amount: '0' }, 'Escribe un monto válido.'],
    ['more than there is', { amount: '9999' }, /No alcanza: Mia tiene \$\s*7\.000 para gastar\./],
  ])('refuses %s before asking', async (_name, over, message) => {
    const form = await openForm();
    await fill(form, over);
    await submit(form);
    expect(form.getByRole('alert')).toHaveTextContent(message);
    expect(form.queryByRole('button', { name: 'Sí, quitar' })).toBeNull();
  });

  it('with nothing to spend it says so and cannot be used', async () => {
    await seedKid({ spendableBalance: 0 });
    const form = await openForm();
    expect(form.getByText('Mia no tiene dinero para gastar.')).toBeInTheDocument();
    expect(form.getByRole('button', { name: 'Quitar dinero' })).toBeDisabled();
  });

  it('an answer lost on the way back: doing it all again charges once', async () => {
    const real = callables(parentFb).punishKid;
    const spy = vi.spyOn(callables(parentFb), 'punishKid').mockImplementationOnce((async (data: never) => {
      await real(data);
      throw Object.assign(new Error('lost'), { code: 'functions/unavailable' });
    }) as never);
    const form = await openForm();
    await fill(form);
    await submit(form);
    await confirm(form);
    expect(await form.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(/internet/i);
    await userEvent.click(form.getByRole('button', { name: 'Cancelar' }));
    await fill(form);
    await submit(form);
    await confirm(form);
    await waitFor(() => expect(form.getByLabelText(/cuánto/i)).toHaveValue(''), { timeout: 5000 });
    // it took nothing this time, so it must not look like a fresh success
    expect(form.getByRole('alert')).toHaveTextContent(/El intento anterior sí se hizo/);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(await spendable()).toBe(5000);
    expect(await entries()).toHaveLength(1);
  });

  function loseNextAnswer() {
    const real = callables(parentFb).punishKid;
    vi.spyOn(callables(parentFb), 'punishKid').mockImplementationOnce((async (data: never) => {
      await real(data);
      throw Object.assign(new Error('lost'), { code: 'functions/unavailable' });
    }) as never);
  }

  it('an answer lost, then the note changed: says the first one went through, charges once', async () => {
    loseNextAnswer();
    const form = await openForm();
    await fill(form);
    await submit(form);
    await confirm(form);
    await form.findByRole('alert', {}, { timeout: 5000 });
    await userEvent.click(form.getByRole('button', { name: 'Cancelar' }));
    await userEvent.type(form.getByLabelText(/nota para/i), 'Pídele perdón');
    await submit(form);
    await confirm(form);
    await waitFor(() => expect(form.getByRole('alert')).toHaveTextContent(/El intento anterior sí se hizo/), { timeout: 5000 });
    expect(await spendable()).toBe(5000);
    expect(await entries()).toHaveLength(1);
    // told, a parent who really wants a second one can do it
    await submit(form);
    await confirm(form);
    await waitFor(async () => expect(await spendable()).toBe(3000), { timeout: 5000 });
  });

  it('an answer lost, then leaving the screen and doing it again: charges once', async () => {
    loseNextAnswer();
    const first = await openForm();
    await fill(first);
    await submit(first);
    await confirm(first);
    await first.findByRole('alert', {}, { timeout: 5000 });
    const again = await openForm();
    await fill(again);
    await submit(again);
    await confirm(again);
    await waitFor(() => expect(again.getByLabelText(/cuánto/i)).toHaveValue(''), { timeout: 5000 });
    expect(await spendable()).toBe(5000);
    expect(await entries()).toHaveLength(1);
  });

  it('two equal punishments on purpose are two', async () => {
    const form = await openForm();
    for (const left of [5000, 3000]) {
      await fill(form);
      await submit(form);
      await confirm(form);
      await waitFor(async () => expect(await spendable()).toBe(left), { timeout: 5000 });
      await waitFor(() => expect(form.getByLabelText(/cuánto/i)).toHaveValue(''));
    }
    expect(await entries()).toHaveLength(2);
  });

  it('the balance dropped while asking: says there is not enough, takes nothing', async () => {
    const form = await openForm();
    await fill(form);
    await submit(form);
    await seedKid({ spendableBalance: 1000 });
    await confirm(form);
    expect(await form.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(/No alcanza/);
    expect(await spendable()).toBe(1000);
    expect(await entries()).toHaveLength(0);
  });
});
