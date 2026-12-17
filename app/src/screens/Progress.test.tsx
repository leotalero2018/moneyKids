import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { weekStart, addWeeks } from '../lib/progress.js';
import { Progress } from './Progress.js';

const failInvoices = vi.hoisted(() => ({ on: false }));
vi.mock('../hooks/useCollection.js', async (orig) => {
  const real = await orig<typeof import('../hooks/useCollection.js')>();
  return {
    ...real,
    useCollection: (q: Parameters<typeof real.useCollection>[0]) => {
      const res = real.useCollection(q);
      const path = (q as { _query?: { path?: { segments?: string[] } } } | null)?._query?.path?.segments?.join('/') ?? '';
      return failInvoices.on && path.endsWith('/invoices')
        ? { docs: [], loading: false, error: new Error('failed-precondition') }
        : res;
    },
  };
});

const familyId = 'famProg';
const monday = weekStart(new Date());
const at = (weekOffset: number, hours: number) => new Date(addWeeks(monday, weekOffset).getTime() + hours * 3600e3);

beforeAll(async () => { await initI18n('es'); });

beforeEach(async () => {
  await clearFirestoreData();
  await signInTestParent('progparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'mia talero', birthYear: 2016, deductionsEnabled: false, spendableBalance: 6000, savingsBalance: 1000,
  });
});

async function approved(id: string, kidId: string, category: string, amount: number, when: Date, extra: object = {}) {
  await seedDoc(`families/${familyId}/invoices/${id}`, {
    kidId, activityId: null, category, description: `Tarea ${id}`, photoPaths: [], status: 'approved',
    requestedAmount: amount, approvedAmount: amount, netAmount: amount, deductions: [],
    eventCount: 2, createdAt: when, approvedAt: when, ...extra,
  });
}

const renderProgress = () => render(<MemoryRouter><SessionProvider><Progress /></SessionProvider></MemoryRouter>);

describe('Progress', () => {
  it('weekly report: tasks, the change from last week, pillars and the reasons', async () => {
    await approved('a', 'k1', 'learn', 5000, at(0, 10), { approvalNote: '¡Lo contaste con detalle!' });
    await approved('b', 'k1', 'courage', 3000, at(0, 30));
    await approved('c', 'k1', 'help', 2000, at(-1, 10));
    renderProgress();
    await waitFor(() => expect(screen.getByTestId('stat-tasks')).toHaveTextContent('2'));
    expect(screen.getByTestId('stat-delta')).toHaveTextContent('▲1');
    expect(screen.getByTestId('stat-earned')).toHaveTextContent(/8[.,]000/);
    expect(screen.getByTestId('pillar-learn')).toHaveTextContent('1');
    expect(screen.getByTestId('pillar-help')).toHaveTextContent('0');
    expect(screen.getByTestId('task-a')).toHaveTextContent('¡Lo contaste con detalle!');
    // eight weeks of bars; going back a week shows last week's one task
    expect(within(screen.getByTestId('trend')).getAllByText(/^\d+$/)).toHaveLength(8);
    expect(screen.getByRole('button', { name: /semana siguiente/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /semana anterior/i }));
    await waitFor(() => expect(screen.getByTestId('stat-tasks')).toHaveTextContent('1'));
    expect(screen.getByTestId('task-c')).toBeInTheDocument();
  });

  it('empty kid: zeros and a plain message, no crash', async () => {
    renderProgress();
    await waitFor(() => expect(screen.getByTestId('stat-tasks')).toHaveTextContent('0'));
    expect(screen.getByText(/sin tareas aprobadas esta semana/i)).toBeInTheDocument();
    expect(await screen.findByText(/aún no hay movimientos/i)).toBeInTheDocument();
  });

  it('wallet running balance: each movement shows the balance right after it', async () => {
    await seedDoc(`families/${familyId}/ledger/credit_a`, {
      kidId: 'k1', type: 'credit', balance: 'spendable', amount: 8000, invoiceId: 'a', at: at(0, 10),
    });
    await seedDoc(`families/${familyId}/ledger/pay1`, {
      kidId: 'k1', type: 'payout', balance: 'spendable', amount: 2000, note: 'efectivo', at: at(0, 20),
    });
    renderProgress();
    const pay = await screen.findByTestId('entry-pay1');
    expect(within(pay).getByTestId('after')).toHaveTextContent(/6[.,]000/);
    expect(within(screen.getByTestId('entry-credit_a')).getByTestId('after')).toHaveTextContent(/8[.,]000/);
  });

  it('switching kid shows that kid\'s report', async () => {
    await seedDoc(`families/${familyId}/kids/k2`, {
      name: 'leon talero', birthYear: 2014, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
    await approved('z', 'k2', 'ideas', 4000, at(0, 12));
    renderProgress();
    await userEvent.click(await screen.findByRole('button', { name: /leon talero/i }));
    await waitFor(() => expect(screen.getByTestId('pillar-ideas')).toHaveTextContent('1'));
    await userEvent.click(screen.getByRole('button', { name: /mia talero/i }));
    await waitFor(() => expect(screen.getByTestId('pillar-ideas')).toHaveTextContent('0'));
  });
});

describe('punishments in the wallet', () => {
  async function punished() {
    await seedDoc(`families/${familyId}/ledger/credit_a`, {
      kidId: 'k1', type: 'credit', balance: 'spendable', amount: 8000, invoiceId: 'a', at: at(0, 10),
    });
    await seedDoc(`families/${familyId}/ledger/punishment_req-0001`, {
      kidId: 'k1', type: 'punishment', balance: 'spendable', amount: 2000, reason: 'hit',
      note: 'Pídele perdón', createdBy: auth.currentUser!.uid, at: at(0, 20),
    });
  }
  const spendable = async () => (await getDocFromServer(doc(db, `families/${familyId}/kids/k1`))).get('spendableBalance');

  it('says what it was, why and who did it, and leaves the week\'s earnings alone', async () => {
    await punished();
    renderProgress();
    const row = await screen.findByTestId('entry-punishment_req-0001');
    expect(row).toHaveTextContent('👊 Castigo: pegó — Pídele perdón');
    expect(row).toHaveTextContent(/−\s*\$\s*2[.,]000/);
    await waitFor(() => expect(row).toHaveTextContent('Leo'));
    expect(within(row).getByTestId('after')).toHaveTextContent(/6[.,]000/);
    expect(within(screen.getByTestId('entry-credit_a')).getByTestId('after')).toHaveTextContent(/8[.,]000/);
    expect(within(screen.getByTestId('entry-credit_a')).queryByRole('button')).toBeNull();
    expect(screen.getByTestId('stat-earned')).not.toHaveTextContent(/2[.,]000/);
  });

  it('a parent known only by their email shows without the address', async () => {
    await punished();
    await seedDoc(`families/${familyId}/members/${auth.currentUser!.uid}`, { role: 'parent', displayName: 'leo@example.test' });
    renderProgress();
    const row = await screen.findByTestId('entry-punishment_req-0001');
    await waitFor(() => expect(row).toHaveTextContent(/· leo/));
    expect(row).not.toHaveTextContent('example.test');
  });

  it('returns it after asking once, and then only says it was returned', async () => {
    await punished();
    renderProgress();
    const row = await screen.findByTestId('entry-punishment_req-0001');
    await userEvent.click(within(row).getByRole('button', { name: 'Devolver' }));
    expect(row).toHaveTextContent(/¿Devolver \$\s*2[.,]000 a Mia Talero\?/);
    await userEvent.click(within(row).getByRole('button', { name: 'Cancelar' }));
    expect(await spendable()).toBe(6000);
    await userEvent.click(within(row).getByRole('button', { name: 'Devolver' }));
    await userEvent.click(within(row).getByRole('button', { name: 'Sí, devolver' }));
    const back = await screen.findByTestId('entry-undo_punishment_req-0001', {}, { timeout: 5000 });
    expect(back).toHaveTextContent('Castigo devuelto');
    expect(back).toHaveTextContent(/\+\s*\$\s*2[.,]000/);
    expect(await spendable()).toBe(8000);
    const original = screen.getByTestId('entry-punishment_req-0001');
    expect(original).toHaveTextContent('Devuelto');
    expect(within(original).queryByRole('button')).toBeNull();
  });
});

describe('Progress keeps its footing', () => {
  it('summary shows the current balances', async () => {
    renderProgress();
    const balances = await screen.findByTestId('balances');
    expect(balances).toHaveTextContent(/6[.,]000/);
    expect(balances).toHaveTextContent(/1[.,]000/);
  });

  it('"Ver más" keeps the movements on screen while the next page loads', async () => {
    for (let i = 0; i < 21; i += 1) {
      await seedDoc(`families/${familyId}/ledger/e${String(i).padStart(2, '0')}`, {
        kidId: 'k1', type: 'credit', balance: 'spendable', amount: 100, invoiceId: `i${i}`, at: at(0, i),
      });
    }
    renderProgress();
    await screen.findByTestId('entry-e20');
    await userEvent.click(screen.getByRole('button', { name: /ver más/i }));
    // the same render that asks for more must still show what was there
    expect(screen.getByTestId('entry-e20')).toBeInTheDocument();
    expect(screen.queryByText(/aún no hay movimientos/i)).toBeNull();
    await screen.findByTestId('entry-e00');
  });

  it('a failed read says so instead of showing an empty week', async () => {
    // the approved-invoices query fails, as it does while its new index builds
    failInvoices.on = true;
    try {
      renderProgress();
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByTestId('stat-tasks')).toBeNull();
    } finally {
      failInvoices.on = false;
    }
  });
});
