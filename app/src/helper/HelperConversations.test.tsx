import { describe, it, expect, beforeAll, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { collection, doc, getDocFromServer, query, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { weekStart } from '../lib/progress.js';
import { InvoiceDetail } from '../screens/InvoiceDetail.js';
import { Progress } from '../screens/Progress.js';
import { sessionsQuery } from '../lib/helperSessions.js';

const familyId = 'famConv';
const monday = weekStart(new Date());
const at = (hours: number) => new Date(monday.getTime() + hours * 3600e3);

beforeAll(async () => { await initI18n('es'); });

beforeEach(async () => {
  await clearFirestoreData();
  await signInTestParent('convparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    helperEnabled: true,
  });
});

async function session(id: string, hours: number, extra: { [k: string]: string | boolean | null | Date | string[] } = {}) {
  await seedDoc(`families/${familyId}/helperSessions/${id}`, {
    kidId: 'k1', activityId: 'act1', activityTitle: `Actividad ${id}`,
    startedAt: at(hours), endsBy: new Date(at(hours).getTime() + 5 * 60e3),
    invoiceId: null, flagged: false, flagReasons: [], seenByParentAt: null, ...extra,
  });
}
const turn = (sid: string, n: number, who: string, text: string) =>
  seedDoc(`families/${familyId}/helperSessions/${sid}/turns/t00${n}`, { who, text, at: at(n) });

async function invoice(id: string, extra: { [k: string]: string | number | null | Date | string[] } = {}) {
  await seedDoc(`families/${familyId}/invoices/${id}`, {
    kidId: 'k1', activityId: null, category: 'learn', description: `Tarea ${id}`, photoPaths: [],
    status: 'approved', requestedAmount: 5000, approvedAmount: 5000, netAmount: 5000, deductions: [],
    eventCount: 2, createdAt: at(10), approvedAt: at(10), ...extra,
  });
}

const renderInvoice = () => render(
  <SessionProvider>
    <MemoryRouter initialEntries={['/invoice/inv1']}>
      <Routes><Route path="/invoice/:invoiceId" element={<InvoiceDetail />} /></Routes>
    </MemoryRouter>
  </SessionProvider>,
);
const renderProgress = (url = '/progress') => render(
  <MemoryRouter initialEntries={[url]}><SessionProvider><Progress /></SessionProvider></MemoryRouter>,
);

afterEach(() => { vi.restoreAllMocks(); });

describe('helper conversations', () => {
  it('invoice shows the transcript of its linked session, kid and helper lines in order', async () => {
    await invoice('inv1');
    await session('s1', 5, { invoiceId: 'inv1' });
    await turn('s1', 1, 'kid', '¿Cómo empiezo?');
    await turn('s1', 2, 'helper', 'Primero elige un libro.');
    renderInvoice();
    const card = await screen.findByRole('group', { name: 'Lo que preguntó al asistente' });
    await within(card).findByText('Primero elige un libro.');
    const text = card.textContent ?? '';
    expect(text.indexOf('¿Cómo empiezo?')).toBeGreaterThan(-1);
    expect(text.indexOf('¿Cómo empiezo?')).toBeLessThan(text.indexOf('Primero elige un libro.'));
  });

  it("the transcript says it comes from the kid's phone and is not proof", async () => {
    await invoice('inv1');
    await session('s1', 5, { invoiceId: 'inv1' });
    await turn('s1', 1, 'kid', '¿Cómo empiezo?');
    renderInvoice();
    const card = await screen.findByRole('group', { name: 'Lo que preguntó al asistente' });
    expect(await within(card).findByText(/lo envía el teléfono del niño/)).toBeInTheDocument();
  });

  it('invoice without sessions has no helper card', async () => {
    await invoice('inv1');
    renderInvoice();
    await screen.findByRole('heading', { name: 'Tarea inv1' });
    expect(screen.queryByText('Lo que preguntó al asistente')).toBeNull();
  });

  it("Progreso lists this week's sessions with and without invoice; flagged first with reason", async () => {
    await invoice('inv1');
    await session('s1', 30, { invoiceId: 'inv1' });
    await session('s2', 10, { flagged: true, flagReasons: ['redirect', 'habló de un secreto'] });
    await session('s3', 50);
    renderProgress();
    const section = await screen.findByRole('group', { name: 'Conversaciones con el asistente' });
    const rows = await within(section).findAllByRole('button', { name: /Actividad/ });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Actividad s2');
    expect(rows[0]).toHaveTextContent('sin factura');
    expect(rows[0]).toHaveTextContent('⚠️ Le sugirió hablar con un adulto, habló de un secreto');
    expect(rows[1]).toHaveTextContent('Actividad s3');
    expect(rows[1]).toHaveTextContent('sin factura');
    expect(rows[2]).toHaveTextContent('Actividad s1');
    expect(rows[2]).toHaveTextContent('con factura');
    expect(rows[2]).not.toHaveTextContent('⚠️');
    expect(within(section).getByText(/es un aviso que envía el teléfono del niño/)).toBeInTheDocument();
  });

  it('opening a flagged session marks it seen', async () => {
    await session('s2', 10, { flagged: true, flagReasons: ['redirect'] });
    await turn('s2', 1, 'kid', 'hola');
    renderProgress();
    await userEvent.click(await screen.findByRole('button', { name: /Actividad s2/ }));
    await screen.findByText('hola');
    await waitFor(async () => {
      const s = await getDocFromServer(doc(db, `families/${familyId}/helperSessions/s2`));
      expect(s.get('seenByParentAt')).toBeTruthy();
    });
  });

  it('a session whose activity was deleted still shows its saved title', async () => {
    await session('s1', 10, { activityTitle: 'Contar monedas' });
    renderProgress();
    expect(await screen.findByRole('button', { name: /Contar monedas/ })).toBeInTheDocument();
  });

  it('a session with no turns shows sin texto', async () => {
    await invoice('inv1');
    await session('s1', 5, { invoiceId: 'inv1' });
    renderInvoice();
    expect(await screen.findByText('🐷 5 min, sin texto')).toBeInTheDocument();
  });

  it('a task with a linked session shows 🐷 usó el asistente', async () => {
    await invoice('inv1');
    await invoice('inv2');
    await session('s1', 5, { invoiceId: 'inv1' });
    renderProgress();
    const task = await screen.findByTestId('task-inv1');
    await waitFor(() => expect(task).toHaveTextContent('🐷 usó el asistente'));
    expect(screen.getByTestId('task-inv2')).not.toHaveTextContent('usó el asistente');
  });

  it('?kid= picks that kid', async () => {
    await seedDoc(`families/${familyId}/kids/k0`, {
      name: 'Ana', birthYear: 2015, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
    await session('s1', 10);
    renderProgress('/progress?kid=k1');
    expect(await screen.findByRole('button', { name: /Actividad s1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mia/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it("a flagged session from last week is listed first this week, and opening it clears it", async () => {
    await session('old', -30, { flagged: true, flagReasons: ['tell_an_adult'] });
    await turn('old', 1, 'kid', 'secreto');
    await session('s1', 10);
    renderProgress();
    const section = await screen.findByRole('group', { name: 'Conversaciones con el asistente' });
    const rows = await within(section).findAllByRole('button', { name: /Actividad/ });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Actividad old');
    expect(rows[0]).toHaveTextContent('⚠️ Le sugirió hablar con un adulto');
    expect(rows[1]).toHaveTextContent('Actividad s1');
    await userEvent.click(rows[0]!);
    await screen.findByText('secreto');
    await waitFor(async () => {
      const s = await getDocFromServer(doc(db, `families/${familyId}/helperSessions/old`));
      expect(s.get('seenByParentAt')).toBeTruthy();
    });
    // it stays on screen while read
    expect(screen.getByText('secreto')).toBeInTheDocument();
  });

  it('a flagged session from this week is not listed twice', async () => {
    await session('s2', 10, { flagged: true, flagReasons: ['redirect'] });
    renderProgress();
    await screen.findByRole('button', { name: /Actividad s2/ });
    expect(screen.getAllByRole('button', { name: /Actividad s2/ })).toHaveLength(1);
  });

  it('viewing a flagged transcript on the invoice marks it seen', async () => {
    await invoice('inv1');
    await session('s1', 5, { invoiceId: 'inv1', flagged: true, flagReasons: ['redirect'] });
    await turn('s1', 1, 'kid', 'hola');
    renderInvoice();
    await screen.findByText('hola');
    await waitFor(async () => {
      const s = await getDocFromServer(doc(db, `families/${familyId}/helperSessions/s1`));
      expect(s.get('seenByParentAt')).toBeTruthy();
    });
  });

  it('the invoice card shows when the session was and how long it lasted', async () => {
    await invoice('inv1');
    await session('s1', 5, { invoiceId: 'inv1' });
    await turn('s1', 1, 'kid', 'hola');
    renderInvoice();
    const card = await screen.findByRole('group', { name: 'Lo que preguntó al asistente' });
    await within(card).findByText('hola');
    expect(card).toHaveTextContent(/\d{1,2}:\d{2}/);
    expect(within(card).getByText(/^\d+ min$/)).toBeInTheDocument();
  });

  it('a collapsed Progreso row shows no made-up length', async () => {
    await session('s1', 10);
    renderProgress();
    const row = await screen.findByRole('button', { name: /Actividad s1/ });
    expect(row).not.toHaveTextContent(/\d+ min/);
  });

  describe('when the query fails', () => {
    const denied = () => query(collection(db, 'families/someoneElse/helperSessions'));
    const failing = () => {
      vi.spyOn(sessionsQuery, 'unseenFlags').mockImplementation(denied);
      vi.spyOn(sessionsQuery, 'forKidWeek').mockImplementation(denied);
    };

    it('a family that never used the helper sees nothing', async () => {
      await seedDoc(`families/${familyId}/kids/k1`, {
        name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      });
      failing();
      renderProgress();
      await screen.findByTestId('week-label');
      // the listener retries ~4.5 s before the error is real (see useCollection); outwait it
      await new Promise((r) => setTimeout(r, 6000));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('group', { name: 'Conversaciones con el asistente' })).toBeNull();
    }, 15000);

    it('a family with the helper on sees the error banner', async () => {
      failing();
      renderProgress();
      await screen.findByRole('alert', {}, { timeout: 9000 });
    }, 15000);
  });
});
