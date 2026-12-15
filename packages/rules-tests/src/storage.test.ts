import { describe, it, beforeEach, afterAll, beforeAll } from 'vitest';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import { setupTestEnv, parentCtx, kidCtx, seed } from './helpers.js';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';

let env: RulesTestEnvironment;
beforeAll(async () => { env = await setupTestEnv(); });
afterAll(async () => { await env.cleanup(); });

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const path = (kid: string, inv: string) => `families/fam1/kids/${kid}/invoices/${inv}/photo1.png`;

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await seed(env, async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'families/fam1'), { name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', deductionRules: [] });
    await setDoc(doc(db, 'families/fam1/members/p1'), { role: 'parent', displayName: 'Leo' });
    await setDoc(doc(db, 'families/fam1/invoices/inv1'), { kidId: 'k1', status: 'draft', requestedAmount: 100, description: '', photoPaths: [] });
    await setDoc(doc(db, 'families/fam1/invoices/inv2'), { kidId: 'k1', status: 'approved', requestedAmount: 100, description: '', photoPaths: [] });
    // sibling k2's editable invoice — used to prove path/owner binding
    await setDoc(doc(db, 'families/fam1/invoices/ret1'), { kidId: 'k1', status: 'returned', requestedAmount: 100, description: '', photoPaths: [] });
    await setDoc(doc(db, 'families/fam1/invoices/cnt1'), { kidId: 'k1', status: 'countered', requestedAmount: 100, description: '', photoPaths: [] });
    await setDoc(doc(db, 'families/fam1/invoices/inv3'), { kidId: 'k2', status: 'draft', requestedAmount: 100, description: '', photoPaths: [] });
    await setDoc(doc(db, 'families/fam1/invoices/snt1'), { kidId: 'k1', status: 'sent', requestedAmount: 100, description: '', photoPaths: [] });
  });
});

describe('photo storage', () => {
  it('owning kid uploads to own editable invoice', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    await assertSucceeds(uploadBytes(ref(storage, path('k1', 'inv1')), png, { contentType: 'image/png' }));
  });
  it('sibling kid can neither upload nor read', async () => {
    const owner = kidCtx(env, 'fam1', 'k1').storage();
    await assertSucceeds(uploadBytes(ref(owner, path('k1', 'inv1')), png, { contentType: 'image/png' }));
    const sibling = kidCtx(env, 'fam1', 'k2').storage();
    await assertFails(uploadBytes(ref(sibling, path('k1', 'inv1')), png, { contentType: 'image/png' }));
    await assertFails(getBytes(ref(sibling, path('k1', 'inv1'))));
  });
  it('parent reads any family photo', async () => {
    const owner = kidCtx(env, 'fam1', 'k1').storage();
    await assertSucceeds(uploadBytes(ref(owner, path('k1', 'inv1')), png, { contentType: 'image/png' }));
    await assertSucceeds(getBytes(ref(parentCtx(env, 'p1').storage(), path('k1', 'inv1'))));
  });
  it('rejects a kid attaching a SIBLING\'s invoice under their own prefix', async () => {
    // inv3 belongs to k2 and is editable; k1 writes it under k1's own path,
    // so every owner check on the path segment passes — only the invoice's
    // own kidId stops this. Regression guard for the storage ownership bug.
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    await assertFails(uploadBytes(ref(storage, path('k1', 'inv3')), png, { contentType: 'image/png' }));
  });
  it('rejects uploads to approved invoices and non-image content', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    await assertFails(uploadBytes(ref(storage, path('k1', 'inv2')), png, { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(storage, path('k1', 'inv1')), png, { contentType: 'application/pdf' }));
  });
});

describe('voice note storage', () => {
  const audioPath = (inv: string, file: string) => `families/fam1/kids/k1/invoices/${inv}/${file}`;
  it('owner kid uploads audio to an editable invoice', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    await assertSucceeds(uploadBytes(ref(storage, audioPath('inv1', 'voice-a.webm')), new Uint8Array(1024), { contentType: 'audio/webm' }));
  });
  it('parent uploads a voice reply to returned and countered invoices', async () => {
    const storage = parentCtx(env, 'p1').storage();
    await assertSucceeds(uploadBytes(ref(storage, audioPath('ret1', 'reply-a.m4a')), new Uint8Array(1024), { contentType: 'audio/mp4' }));
    await assertSucceeds(uploadBytes(ref(storage, audioPath('cnt1', 'reply-a.m4a')), new Uint8Array(1024), { contentType: 'audio/mp4' }));
  });
  it('owner kid cannot upload to or delete a parent reply, parent can; kid voice stays writable', async () => {
    const kid = kidCtx(env, 'fam1', 'k1').storage();
    const parent = parentCtx(env, 'p1').storage();
    const reply = audioPath('ret1', 'reply-x.webm');
    await assertFails(uploadBytes(ref(kid, reply), new Uint8Array(1024), { contentType: 'audio/webm' }));
    await assertSucceeds(uploadBytes(ref(parent, reply), new Uint8Array(1024), { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(kid, reply), new Uint8Array(512), { contentType: 'audio/webm' }));
    await assertFails(deleteObject(ref(kid, reply)));
    await assertSucceeds(getBytes(ref(kid, reply)));
    await assertSucceeds(uploadBytes(ref(kid, audioPath('ret1', 'voice-x.webm')), new Uint8Array(1024), { contentType: 'audio/webm' }));
    await assertSucceeds(deleteObject(ref(parent, reply)));
  });
  it('audio is capped at 2 MB, images keep 5 MB', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    const MB = 1024 * 1024;
    await assertSucceeds(uploadBytes(ref(storage, audioPath('inv1', 'ok.webm')), new Uint8Array(2 * MB), { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(storage, audioPath('inv1', 'big.webm')), new Uint8Array(2 * MB + 1), { contentType: 'audio/webm' }));
    await assertSucceeds(uploadBytes(ref(storage, audioPath('inv1', 'p3.png')), new Uint8Array(3 * MB), { contentType: 'image/png' }));
    await assertFails(uploadBytes(ref(storage, audioPath('inv1', 'p6.png')), new Uint8Array(5 * MB + 1), { contentType: 'image/png' }));
  });
  it('a sibling kid cannot read the owner\'s audio', async () => {
    const owner = kidCtx(env, 'fam1', 'k1').storage();
    await assertSucceeds(uploadBytes(ref(owner, audioPath('inv1', 'voice-a.webm')), new Uint8Array(1024), { contentType: 'audio/webm' }));
    await assertFails(getBytes(ref(kidCtx(env, 'fam1', 'k2').storage(), audioPath('inv1', 'voice-a.webm'))));
  });
  it('still rejects other content types and non-writable invoices', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    await assertFails(uploadBytes(ref(storage, audioPath('inv1', 'x.pdf')), new Uint8Array(10), { contentType: 'application/pdf' }));
    await assertFails(uploadBytes(ref(storage, audioPath('inv2', 'v.webm')), new Uint8Array(10), { contentType: 'audio/webm' }));
  });
});

describe('deleting a kid invoice', () => {
  // the app deletes an invoice's files while it is a draft, taking a sent
  // invoice back first: a sent invoice's files are locked for the kid
  it('owner kid deletes their photo and voice note on a draft', async () => {
    const storage = kidCtx(env, 'fam1', 'k1').storage();
    const photo = path('k1', 'inv1');
    const voice = 'families/fam1/kids/k1/invoices/inv1/voice.webm';
    await uploadBytes(ref(storage, photo), png, { contentType: 'image/png' });
    await uploadBytes(ref(storage, voice), new Uint8Array(10), { contentType: 'audio/webm' });
    await assertSucceeds(deleteObject(ref(storage, photo)));
    await assertSucceeds(deleteObject(ref(storage, voice)));
  });

  it('owner kid cannot delete files of a sent invoice, nor a sibling of a draft', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path('k1', 'snt1')), png, { contentType: 'image/png' });
      await uploadBytes(ref(ctx.storage(), path('k1', 'inv1')), png, { contentType: 'image/png' });
    });
    await assertFails(deleteObject(ref(kidCtx(env, 'fam1', 'k1').storage(), path('k1', 'snt1'))));
    await assertFails(deleteObject(ref(kidCtx(env, 'fam1', 'k2').storage(), path('k1', 'inv1'))));
  });
});
