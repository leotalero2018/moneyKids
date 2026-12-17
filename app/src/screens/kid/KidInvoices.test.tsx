import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { doc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { KidInvoices } from './KidInvoices.js';

const familyId = 'famHist';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });

async function seedHistory(birthYear: number): Promise<void> {
  await signInTestParent('histparent');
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
    name: 'Mia', birthYear, deductionsEnabled: true,
    spendableBalance: 4000, savingsBalance: 1000,
  });
  await seedDoc(`families/${familyId}/kids/k2`, {
    name: 'Sib', birthYear: 2014, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  await seedDoc(`families/${familyId}/invoices/appr1`, {
    kidId: 'k1', activityId: null, description: 'Leí un libro', photoPaths: [],
    status: 'approved', requestedAmount: 5000, approvedAmount: 5000, netAmount: 4000,
    deductions: [{
      nameEs: 'Ahorro', nameEn: 'Savings', basisPoints: 2000,
      destination: 'savings', amount: 1000,
    }],
    eventCount: 2, createdAt: new Date('2026-09-01'),
  });
  await seedDoc(`families/${familyId}/invoices/sent1`, {
    kidId: 'k1', activityId: null, description: 'Ordené mi cuarto', photoPaths: [],
    status: 'sent', requestedAmount: 3000, eventCount: 1, createdAt: new Date('2026-09-02'),
  });
  // a sibling's invoice: the kid-constrained query must never surface it
  await seedDoc(`families/${familyId}/invoices/sib1`, {
    kidId: 'k2', activityId: null, description: 'Secreto de mi hermano', photoPaths: [],
    status: 'sent', requestedAmount: 9000, eventCount: 1, createdAt: new Date('2026-09-03'),
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
}

function renderHistory() {
  return render(
    <MemoryRouter>
      <KidSessionProvider><KidInvoices /></KidSessionProvider>
    </MemoryRouter>,
  );
}

describe('money taken away', () => {
  const ledger = (id: string, data: object) => seedDoc(`families/${familyId}/ledger/${id}`, {
    kidId: 'k1', type: 'punishment', balance: 'spendable', amount: 2000, note: '', createdBy: 'p1', ...data,
  });

  it('listed after the invoices, newest first, saying which came back; never a sibling’s', async () => {
    await seedHistory(2016);
    await ledger('p_old', { reason: 'hit', note: 'Pídele perdón', at: new Date('2026-09-05T12:00:00') });
    await ledger('p_new', { reason: 'xyz', amount: 500, note: 'Algo nuevo', at: new Date('2026-09-09T12:00:00') });
    await ledger('undo_p_old', { type: 'punishment-undo', undoes: 'p_old', at: new Date('2026-09-06T12:00:00') });
    await ledger('p_sib', { kidId: 'k2', reason: 'lie', note: 'De mi hermano', at: new Date('2026-09-07T12:00:00') });
    renderHistory();
    const heading = await screen.findByRole('heading', { name: 'Dinero que me quitaron' });
    const invoice = await screen.findByTestId('invoice-appr1');
    expect(invoice.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rows = screen.getAllByTestId(/^punishment-/);
    expect(rows.map((r) => r.dataset.testid)).toEqual(['punishment-p_new', 'punishment-p_old']);
    expect(rows[1]).toHaveTextContent('👊');
    expect(rows[1]).toHaveTextContent(/porque pegaste/i);
    expect(rows[1]).toHaveTextContent('“Pídele perdón”');
    expect(rows[1]).toHaveTextContent(/5.*sept?/);
    expect(rows[1]).toHaveTextContent(/−\s*\$\s*2\.000/);
    expect(rows[1]).toHaveTextContent('Te lo devolvieron');
    expect(rows[0]).toHaveTextContent('“Algo nuevo”');
    expect(rows[0]).not.toHaveTextContent(/Te lo devolvieron|kidPunish/);
    expect(screen.queryByText(/De mi hermano/)).toBeNull();
  });

  it('nothing taken: no section at all', async () => {
    await seedHistory(2016);
    renderHistory();
    await screen.findByTestId('invoice-appr1');
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByText('Dinero que me quitaron')).toBeNull();
  });

  it('no invoices yet, but a punishment: both the invitation and the list', async () => {
    await seedHistory(2016);
    for (const id of ['appr1', 'sent1']) {
      await seedDoc(`families/${familyId}/invoices/${id}`, {
        kidId: 'k2', activityId: null, description: 'x', photoPaths: [], status: 'sent', requestedAmount: 1, eventCount: 1, createdAt: new Date(),
      });
    }
    await ledger('p1', { reason: 'mess', at: new Date() });
    renderHistory();
    expect(await screen.findByTestId('punishment-p1')).toHaveTextContent('🧸');
    expect(screen.getByRole('link', { name: /⭐|actividad|ganar/i })).toBeInTheDocument();
  });
});

describe('KidInvoices', () => {
  it('lists only this kid’s invoices, newest first', async () => {
    await seedHistory(2016);
    renderHistory();
    const items = await screen.findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Ordené mi cuarto'); // Sep 2
    expect(items[1]).toHaveTextContent('Leí un libro');     // Sep 1
    expect(screen.queryByText(/Secreto de mi hermano/)).toBeNull();
  });

  it('names the activity with its picture and shows each status with an icon', async () => {
    await seedHistory(2020);
    await seedDoc(`families/${familyId}/activities/act1`, {
      titleEs: 'Lee un libro y cuéntamelo', titleEn: 'Read a book', descriptionEs: '', descriptionEn: '',
      suggestedPrice: 5000, category: 'learn', icon: 'book', repeatable: true, active: true,
      createdBy: 'p', createdAt: new Date(),
    });
    // an older draft whose description is only the pillar's name
    await seedDoc(`families/${familyId}/invoices/draft1`, {
      kidId: 'k1', activityId: 'act1', category: 'learn', description: 'Aprender', photoPaths: [],
      status: 'draft', requestedAmount: 5000, eventCount: 0, createdAt: new Date('2026-09-03'),
    });
    renderHistory();
    const draft = await screen.findByTestId('invoice-draft1');
    await waitFor(() => expect(draft).toHaveTextContent('Lee un libro y cuéntamelo'));
    expect(draft).toHaveTextContent('📚');
    expect(draft).toHaveTextContent('✏️');
    expect(draft).toHaveTextContent(/sin enviar/i);
    expect(screen.getByTestId('invoice-appr1')).toHaveTextContent('✅');
    expect(within(draft).getByRole('link', { name: /ver/i })).toHaveAttribute('href', '/kid/invoice/draft1');
    // a kid who can't read hears which invoice each link opens, not just "Ver"
    expect(within(draft).getByRole('link', { name: /ver/i }).getAttribute('data-speak'))
      .toMatch(/Lee un libro y cuéntamelo/);
    // finished invoices open too, to see the photos and the answer again
    expect(within(screen.getByTestId('invoice-appr1')).getByRole('link', { name: /ver/i }))
      .toHaveAttribute('href', '/kid/invoice/appr1');
    // what needs the kid comes first
    expect(screen.getAllByRole('listitem')[0]).toBe(draft);
  });

  it('shows the parent\'s reason on an approved invoice', async () => {
    await seedHistory(2016);
    await seedDoc(`families/${familyId}/invoices/good1`, {
      kidId: 'k1', activityId: null, description: 'Ayudé en la cocina', photoPaths: [],
      status: 'approved', requestedAmount: 3000, approvedAmount: 3000, netAmount: 3000, deductions: [],
      approvalNote: '¡Picaste todo muy bien!', eventCount: 2, createdAt: new Date('2026-09-06'),
    });
    renderHistory();
    expect(await screen.findByTestId('praise-good1')).toHaveTextContent('¡Picaste todo muy bien!');
  });

  it('explains an approval for less than was asked', async () => {
    await seedHistory(2016);
    await seedDoc(`families/${familyId}/invoices/cut1`, {
      kidId: 'k1', activityId: null, description: 'Lavé el carro', photoPaths: [],
      status: 'approved', requestedAmount: 4000, approvedAmount: 2000, netAmount: 2000, deductions: [],
      counterOffer: { amount: 2000, note: 'Faltó secarlo', parentId: 'p', at: new Date() },
      eventCount: 3, createdAt: new Date('2026-09-05'),
    });
    renderHistory();
    const cut = await screen.findByTestId('cut-cut1');
    expect(cut.querySelector('s')).toHaveTextContent(/4[.,]?000/);
    expect(cut).toHaveTextContent(/2[.,]?000/);
    expect(cut).toHaveTextContent('Faltó secarlo');
  });

  it('shows the pay stub on an approved invoice', async () => {
    await seedHistory(2016);
    renderHistory();
    const stub = await screen.findByTestId('paystub-appr1');
    await waitFor(() => expect(stub).toHaveTextContent(/5[.,]?000/)); // gross
    expect(stub).toHaveTextContent(/Ahorro/);    // the line item, in Spanish
    expect(stub).toHaveTextContent(/1[.,]?000/); // withheld to savings
    expect(stub).toHaveTextContent(/4[.,]?000/); // net
  });

  it('shows earnings stats only in the oldest mode', async () => {
    await seedHistory(2011); // age 15
    renderHistory();
    await waitFor(() => expect(screen.getByTestId('stats')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('stats')).toHaveTextContent(/5[.,]?000/));
  });

  it('hides stats for younger kids', async () => {
    await seedHistory(2020); // age 6
    renderHistory();
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('stats')).toBeNull();
  });
});
