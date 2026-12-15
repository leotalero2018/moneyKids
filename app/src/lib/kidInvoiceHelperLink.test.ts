import { describe, it, expect, beforeEach, vi } from 'vitest';
import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from './callables.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { createDraft, sendInvoice } from './kidInvoice.js';
import type { InvoiceDoc } from './invoiceActions.js';

const link = vi.hoisted(() => vi.fn());
vi.mock('./helperSessions.js', async (orig) => ({
  ...(await orig<typeof import('./helperSessions.js')>()),
  linkHelperSessions: link,
}));

const familyId = 'famLinkFail';

beforeEach(async () => {
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  await signInTestParent('linkfailparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), { name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [] });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
});

describe('sendInvoice when attaching helper conversations fails', () => {
  it('the invoice is still sent, with its event', async () => {
    link.mockRejectedValueOnce(new Error('permission-denied'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fb = kidBundle();
    const { id, written } = createDraft(fb, {
      familyId, kidId: 'k1', activityId: 'a1', description: 'hice', requestedAmount: 1000,
    });
    await written;
    const ref = doc(fb.db, `families/${familyId}/invoices/${id}`);
    const draft = { id, ...(await getDocFromServer(ref)).data() } as InvoiceDoc;
    await sendInvoice(fb, { familyId, invoice: draft });
    expect(link).toHaveBeenCalledTimes(1);
    const sent = await getDocFromServer(ref);
    expect(sent.get('status')).toBe('sent');
    expect((await getDocFromServer(doc(ref, 'events', `e${sent.get('eventCount')}`))).get('to')).toBe('sent');
    warn.mockRestore();
  });
});
