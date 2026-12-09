import { Blob as NodeBlob } from 'node:buffer';
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { doc, getDoc } from 'firebase/firestore';
import { getBytes, ref } from 'firebase/storage';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from './callables.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { initI18n } from '../i18n/index.js';
import {
  attachVoiceNote, removeVoiceNote, extensionFor, pickRecordingMimeType, MAX_VOICE_BYTES,
} from './voiceNotes.js';

const familyId = 'famVoice';
const invoiceId = 'inv1';

// jsdom's Blob is not a Node Blob, so Node's fetch (which the Storage SDK
// uses under Node) cannot send it. A real browser has one Blob.
beforeAll(async () => { vi.stubGlobal('Blob', NodeBlob); await initI18n('es'); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });

async function setup() {
  await signInTestParent('voiceparent');
  const uid = parentFb.auth.currentUser!.uid;
  await seedDoc(`families/${familyId}`, {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  await seedDoc(`families/${familyId}/members/${uid}`, { role: 'parent', displayName: 'L' });
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2020, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
  });
  await seedDoc(`families/${familyId}/invoices/${invoiceId}`, {
    kidId: 'k1', activityId: null, description: 'x', photoPaths: [], status: 'draft',
    requestedAmount: 1000, eventCount: 0, createdAt: new Date(),
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  await signInTestKid(data.code);
  return kidBundle();
}

const audio = (size: number, type = 'audio/webm') => new Blob([new Uint8Array(size)], { type });
const voicePath = async (fb: ReturnType<typeof kidBundle>) =>
  (await getDoc(doc(fb.db, `families/${familyId}/invoices/${invoiceId}`))).get('voicePath');

describe('pickRecordingMimeType / extensionFor', () => {
  it('picks the first supported in preference order', () => {
    expect(pickRecordingMimeType((t) => t === 'audio/webm')).toBe('audio/webm');
    expect(pickRecordingMimeType(() => true)).toBe('audio/mp4');
    expect(pickRecordingMimeType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickRecordingMimeType(() => false)).toBeNull();
  });
  it('maps types to extensions, ignoring codec params', () => {
    expect(extensionFor('audio/mp4')).toBe('m4a');
    expect(extensionFor('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionFor('audio/ogg')).toBe('ogg');
  });
});

describe('attachVoiceNote', () => {
  it('attaches, replaces (deleting the previous object), and removes', async () => {
    const fb = await setup();
    const prefix = `families/${familyId}/kids/k1/invoices/${invoiceId}/`;
    const first = await attachVoiceNote(fb, {
      familyId, kidId: 'k1', invoiceId, blob: audio(1024), field: 'voicePath',
    });
    expect(first.startsWith(prefix)).toBe(true);
    expect(first.endsWith('.webm')).toBe(true);
    expect(await voicePath(fb)).toBe(first);
    expect((await getBytes(ref(fb.storage, first))).byteLength).toBe(1024);

    const second = await attachVoiceNote(fb, {
      familyId, kidId: 'k1', invoiceId, blob: audio(2048), field: 'voicePath', previous: first,
    });
    expect(second).not.toBe(first);
    expect(await voicePath(fb)).toBe(second);
    await expect(getBytes(ref(fb.storage, first))).rejects.toThrow();

    await removeVoiceNote(fb, { familyId, invoiceId, path: second });
    expect(await voicePath(fb)).toBeNull();
    await expect(getBytes(ref(fb.storage, second))).rejects.toThrow();
  });

  it('records parentVoiceEvent with a parent reply and requires an eventCount', async () => {
    const fb = await setup();
    await expect(attachVoiceNote(fb, {
      familyId, kidId: 'k1', invoiceId, blob: audio(10), field: 'parentVoicePath',
    })).rejects.toThrow(/eventCount/);
  });

  it('rejects oversize and non-audio before uploading', async () => {
    const fb = await setup();
    await expect(attachVoiceNote(fb, {
      familyId, kidId: 'k1', invoiceId, blob: audio(MAX_VOICE_BYTES + 1), field: 'voicePath',
    })).rejects.toThrow(/large/);
    await expect(attachVoiceNote(fb, {
      familyId, kidId: 'k1', invoiceId, blob: audio(10, 'image/png'), field: 'voicePath',
    })).rejects.toThrow(/audio/);
    expect(await voicePath(fb)).toBeUndefined();
  });
});
