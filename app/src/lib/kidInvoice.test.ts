import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  collection, doc, getDocFromServer, getDocsFromServer, query, where, writeBatch,
} from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from './callables.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { createDraft, updateDraft, deleteDraft, sendInvoice, takeBackInvoice, deleteInvoice } from './kidInvoice.js';
import { arrayUnion, updateDoc } from 'firebase/firestore';
import type { InvoiceDoc } from './invoiceActions.js';
import { deleteObject } from 'firebase/storage';

// Storage cannot run under jsdom: deletes are simulated per path. A path with
// "missing" is already gone; one with "flaky" fails for a real reason.
vi.mock('firebase/storage', async (orig) => {
  const actual = await orig<typeof import('firebase/storage')>();
  return {
    ...actual,
    deleteObject: vi.fn(async (r: { fullPath: string }) => {
      if (r.fullPath.includes('missing')) throw Object.assign(new Error('gone'), { code: 'storage/object-not-found' });
      if (r.fullPath.includes('flaky')) throw Object.assign(new Error('net'), { code: 'storage/retry-limit-exceeded' });
    }),
  };
});

const familyId = 'famDraft';

async function seedKidSession(): Promise<void> {
  await signInTestParent('draftparent');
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
    name: 'Mia', birthYear: 2016, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  await seedDoc(`families/${familyId}/kids/k2`, {
    name: 'Sib', birthYear: 2014, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
}

beforeEach(async () => {
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  await seedKidSession();
});

describe('createDraft', () => {
  it('writes a draft the rules accept, with a server timestamp', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null,
      description: 'Leí un libro', requestedAmount: 5000,
    });
    await written;
    const snap = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`));
    expect(snap.get('status')).toBe('draft');
    expect(snap.get('eventCount')).toBe(0);
    expect(snap.get('photoPaths')).toEqual([]);
    expect(snap.get('createdAt')).toBeTruthy();
    expect(Object.keys(snap.data()!).sort()).toEqual([
      'activityId', 'createdAt', 'description', 'eventCount',
      'kidId', 'photoPaths', 'requestedAmount', 'status',
    ]);
  });

  it('stores an optional pillar category for a free-form invoice', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null,
      description: 'Ordené mi cuarto', requestedAmount: 3000, category: 'help',
    });
    await written;
    const snap = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`));
    expect(snap.get('category')).toBe('help');
  });

  it('cannot create an invoice for a sibling', async () => {
    // the local write succeeds optimistically; the SERVER refuses it
    await expect(createDraft(kidBundle(), {
      familyId, kidId: 'k2', activityId: null, description: 'no', requestedAmount: 100,
    }).written).rejects.toThrow();
  });

  it('refuses a non-positive amount and an over-long description locally', async () => {
    // validation throws synchronously, before any write is queued
    expect(() => createDraft(kidBundle(), {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 0,
    })).toThrow(/amount/i);
    expect(() => createDraft(kidBundle(), {
      familyId, kidId: 'k1', activityId: null, description: 'x'.repeat(1001), requestedAmount: 100,
    })).toThrow(/description/i);
  });
});

describe('updateDraft', () => {
  it('edits the fields a draft allows', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'antes', requestedAmount: 5000,
    });
    await written;
    await updateDraft(kidFb, {
      familyId, invoiceId: id, status: 'draft',
      fields: { description: 'después', requestedAmount: 6000, activityId: 'act1' },
    });
    const snap = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`));
    expect(snap.get('description')).toBe('después');
    expect(snap.get('requestedAmount')).toBe(6000);
    expect(snap.get('activityId')).toBe('act1');
  });

  it('does not send activityId once the invoice has left draft', async () => {
    // the rules allow activityId edits ONLY in draft; sending it from a
    // returned invoice would fail the whole write, losing the kid's edit
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: 'act1', description: 'x', requestedAmount: 100,
    });
    await written;
    await seedDoc(`families/${familyId}/invoices/${id}`, {
      kidId: 'k1', activityId: 'act1', description: 'x', photoPaths: [],
      status: 'returned', requestedAmount: 100, eventCount: 2, createdAt: new Date(),
    });
    await updateDraft(kidFb, {
      familyId, invoiceId: id, status: 'returned',
      fields: { description: 'mejor', requestedAmount: 200, activityId: 'act9' },
    });
    const snap = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`));
    expect(snap.get('description')).toBe('mejor');
    expect(snap.get('activityId')).toBe('act1'); // silently dropped, not rejected
  });

  it('cannot edit an approved invoice', async () => {
    const id = 'approved1';
    await seedDoc(`families/${familyId}/invoices/${id}`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
      status: 'approved', requestedAmount: 100, approvedAmount: 100, netAmount: 100,
      deductions: [], eventCount: 2, createdAt: new Date(),
    });
    await expect(updateDraft(kidBundle(), {
      familyId, invoiceId: id, status: 'approved', fields: { description: 'nope' },
    })).rejects.toThrow(/editable/i);
  });
});

describe('deleteDraft', () => {
  it('deletes a draft but not a sent invoice', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    await deleteDraft(kidFb, familyId, id);

    // observe the absence through the kid's own constrained QUERY, not a
    // direct get: the kid read rule dereferences resource.data.kidId, so
    // getting a document that no longer exists is denied rather than
    // returning an empty snapshot. A query simply stops listing it, which is
    // also how the UI notices.
    const mine = query(
      collection(kidFb.db, `families/${familyId}/invoices`),
      where('kidId', '==', 'k1'),
    );
    expect((await getDocsFromServer(mine)).docs.map((d) => d.id)).not.toContain(id);

    await seedDoc(`families/${familyId}/invoices/sent1`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
      status: 'sent', requestedAmount: 100, eventCount: 1, createdAt: new Date(),
    });
    await expect(deleteDraft(kidFb, familyId, 'sent1')).rejects.toThrow();
    // and it is still there afterwards
    expect((await getDocsFromServer(mine)).docs.map((d) => d.id)).toContain('sent1');
  });
});

async function load(invoiceId: string): Promise<InvoiceDoc> {
  const snap = await getDocFromServer(
    doc(kidBundle().db, `families/${familyId}/invoices/${invoiceId}`),
  );
  return { ...snap.data(), id: snap.id } as InvoiceDoc;
}

describe('sendInvoice', () => {
  it('sends a draft with a matching event that snapshots the amount', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'Leí un libro', requestedAmount: 5000,
    });
    await written;
    await sendInvoice(kidFb, { familyId, invoice: await load(id) });

    const after = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`));
    expect(after.get('status')).toBe('sent');
    expect(after.get('eventCount')).toBe(1);
    const event = await getDocFromServer(
      doc(kidFb.db, `families/${familyId}/invoices/${id}/events/e1`),
    );
    expect(event.get('from')).toBe('draft');
    expect(event.get('to')).toBe('sent');
    expect(event.get('kidId')).toBe('k1');
    expect(event.get('actorUid')).toBe(`kid_${familyId}_k1`);
    // the amount as of THIS send, so the negotiation history survives edits
    expect(event.get('requestedAmount')).toBe(5000);
  });

  it('resends a returned invoice at a revised amount, keeping both events', async () => {
    const kidFb = kidBundle();
    await seedDoc(`families/${familyId}/invoices/ret1`, {
      kidId: 'k1', activityId: null, description: 'primera', photoPaths: [],
      status: 'returned', requestedAmount: 5000, eventCount: 2, createdAt: new Date(),
    });
    await updateDraft(kidFb, {
      familyId, invoiceId: 'ret1', status: 'returned',
      fields: { description: 'mejor explicado', requestedAmount: 6000 },
    });
    await sendInvoice(kidFb, { familyId, invoice: await load('ret1') });

    const after = await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/ret1`));
    expect(after.get('status')).toBe('sent');
    expect(after.get('eventCount')).toBe(3);
    const event = await getDocFromServer(
      doc(kidFb.db, `families/${familyId}/invoices/ret1/events/e3`),
    );
    expect(event.get('from')).toBe('returned');
    expect(event.get('requestedAmount')).toBe(6000); // the revised ask
  });

  it('refuses to send from a status the rules do not allow', async () => {
    await seedDoc(`families/${familyId}/invoices/appr1`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
      status: 'approved', requestedAmount: 100, approvedAmount: 100, netAmount: 100,
      deductions: [], eventCount: 2, createdAt: new Date(),
    });
    await expect(
      sendInvoice(kidBundle(), { familyId, invoice: await load('appr1') }),
    ).rejects.toThrow(/sent from/i);
  });

  it('rejects an over-long note before writing anything', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    await expect(sendInvoice(kidFb, {
      familyId, invoice: await load(id), note: 'x'.repeat(501),
    })).rejects.toThrow(/note/i);
    expect((await getDocFromServer(doc(kidFb.db, `families/${familyId}/invoices/${id}`)))
      .get('status')).toBe('draft');
  });
});

describe('takeBackInvoice', () => {
  it('moves an invoice sent straight from draft back to draft, with its event', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'oops', requestedAmount: 100,
    });
    await written;
    await sendInvoice(kidFb, { familyId, invoice: await load(id) });
    await takeBackInvoice(kidFb, { familyId, invoice: await load(id) });

    const after = await load(id);
    expect(after.status).toBe('draft');
    expect(after.eventCount).toBe(2);
    const e2 = await getDocFromServer(doc(parentFb.db, `families/${familyId}/invoices/${id}/events/e2`));
    expect(e2.get('from')).toBe('sent');
    expect(e2.get('to')).toBe('draft');
    expect(e2.get('kidId')).toBe('k1');
  });

  it('refuses once the parent has answered the invoice', async () => {
    await seedDoc(`families/${familyId}/invoices/neg1`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
      status: 'sent', requestedAmount: 100, eventCount: 3, createdAt: new Date(),
    });
    const ev = (from: string, to: string) => ({
      from, to, actorUid: 'x', at: new Date(), note: '', kidId: 'k1',
      ...(to === 'sent' ? { requestedAmount: 100 } : {}),
    });
    await seedDoc(`families/${familyId}/invoices/neg1/events/e1`, ev('draft', 'sent'));
    await seedDoc(`families/${familyId}/invoices/neg1/events/e2`, ev('sent', 'returned'));
    await seedDoc(`families/${familyId}/invoices/neg1/events/e3`, ev('returned', 'sent'));
    await expect(takeBackInvoice(kidBundle(), { familyId, invoice: await load('neg1') })).rejects.toThrow();
    expect((await load('neg1')).status).toBe('sent');
  });

  it('will not try from a status other than sent', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    await expect(takeBackInvoice(kidFb, { familyId, invoice: await load(id) })).rejects.toThrow(/sent/);
  });
});

describe('deleteInvoice', () => {
  // Storage cannot run under jsdom (no app test touches it); which files a kid
  // may delete, and that a sent invoice's are locked, is pinned in
  // packages/rules-tests/src/storage.test.ts. Here: the documents.
  it('deletes a sent invoice together with its whole history', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'oops', requestedAmount: 100,
    });
    await written;
    await sendInvoice(kidFb, { familyId, invoice: await load(id) });

    await deleteInvoice(kidFb, { familyId, invoice: await load(id) });

    const mine = query(collection(kidFb.db, `families/${familyId}/invoices`), where('kidId', '==', 'k1'));
    expect((await getDocsFromServer(mine)).docs.map((d) => d.id)).not.toContain(id);
    const events = await getDocsFromServer(collection(parentFb.db, `families/${familyId}/invoices/${id}/events`));
    expect(events.size).toBe(0);
  });

  it('still deletes when a listed file is already gone', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    await updateDoc(doc(kidFb.db, `families/${familyId}/invoices/${id}`), {
      photoPaths: arrayUnion(`families/${familyId}/kids/k1/invoices/${id}/missing.jpg`),
    });
    await deleteInvoice(kidFb, { familyId, invoice: await load(id) });
    const mine = query(collection(kidFb.db, `families/${familyId}/invoices`), where('kidId', '==', 'k1'));
    expect((await getDocsFromServer(mine)).docs.map((d) => d.id)).not.toContain(id);
  });

  it('deletes every listed file before the documents', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    const base = `families/${familyId}/kids/k1/invoices/${id}`;
    await updateDoc(doc(kidFb.db, `families/${familyId}/invoices/${id}`), {
      photoPaths: arrayUnion(`${base}/p1.jpg`), voicePath: `${base}/voice.webm`,
    });
    vi.mocked(deleteObject).mockClear();
    await deleteInvoice(kidFb, { familyId, invoice: await load(id) });
    const deleted = vi.mocked(deleteObject).mock.calls.map(([r]) => (r as { fullPath: string }).fullPath);
    expect(deleted.sort()).toEqual([`${base}/p1.jpg`, `${base}/voice.webm`]);
  });

  it('keeps the invoice (as a draft) when a file cannot be deleted, so Borrar can be retried', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    await updateDoc(doc(kidFb.db, `families/${familyId}/invoices/${id}`), {
      photoPaths: arrayUnion(`families/${familyId}/kids/k1/invoices/${id}/flaky.jpg`),
    });
    await sendInvoice(kidFb, { familyId, invoice: await load(id) });
    await expect(deleteInvoice(kidFb, { familyId, invoice: await load(id) })).rejects.toThrow();
    expect((await load(id)).status).toBe('draft');
  });

  it('reads the invoice fresh, so history added on another device is deleted too', async () => {
    const kidFb = kidBundle();
    const { id, written } = createDraft(kidFb, {
      familyId, kidId: 'k1', activityId: null, description: 'x', requestedAmount: 100,
    });
    await written;
    const stale = await load(id); // eventCount 0
    await sendInvoice(kidFb, { familyId, invoice: await load(id) });
    await takeBackInvoice(kidFb, { familyId, invoice: await load(id) }); // eventCount 2
    await deleteInvoice(kidFb, { familyId, invoice: stale });
    const events = await getDocsFromServer(collection(parentFb.db, `families/${familyId}/invoices/${id}/events`));
    expect(events.size).toBe(0);
  });

  it('leaves an invoice the parent answered alone', async () => {
    await seedDoc(`families/${familyId}/invoices/ret1`, {
      kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
      status: 'returned', requestedAmount: 100, eventCount: 2, createdAt: new Date(),
    });
    await expect(deleteInvoice(kidBundle(), { familyId, invoice: await load('ret1') })).rejects.toThrow();
    expect((await load('ret1')).status).toBe('returned');
  });
});
