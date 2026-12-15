import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { weekStart } from '../lib/progress.js';
import { InvoiceDetail } from '../screens/InvoiceDetail.js';
import { Progress } from '../screens/Progress.js';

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
});
