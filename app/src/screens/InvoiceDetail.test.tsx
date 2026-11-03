import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { doc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { InvoiceDetail } from './InvoiceDetail.js';
import { attachVoiceNote } from '../lib/voiceNotes.js';

vi.mock('../lib/voiceNotes.js', async (orig) => {
  const actual = await orig<typeof import('../lib/voiceNotes.js')>();
  return { ...actual, attachVoiceNote: vi.fn() };
});
vi.mock('firebase/storage', async (orig) => {
  const actual = await orig<typeof import('firebase/storage')>();
  return { ...actual, getDownloadURL: vi.fn(async () => 'http://localhost/clip.webm') };
});

const familyId = 'famVR';

class Rec {
  static isTypeSupported = () => true;
  state = 'inactive'; mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array(10)], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { vi.unstubAllGlobals(); });

beforeEach(async () => {
  vi.mocked(attachVoiceNote).mockReset();
  vi.mocked(attachVoiceNote).mockResolvedValue('families/x/y');
  vi.stubGlobal('MediaRecorder', Rec);
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: async () => ({ getTracks: () => [] }) }, configurable: true,
  });
  await clearFirestoreData();
  await signInTestParent('vrparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
});

async function seedInvoice(extra: Record<string, string> = {}) {
  await seedDoc(`families/${familyId}/invoices/inv1`, {
    kidId: 'k1', activityId: null, description: 'Leí un libro', photoPaths: [],
    status: 'sent', requestedAmount: 5000, eventCount: 1, createdAt: new Date(), ...extra,
  });
}

function renderDetail() {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={['/invoice/inv1']}>
        <Routes><Route path="/invoice/:invoiceId" element={<InvoiceDetail />} /></Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

async function recordReply() {
  await userEvent.click(await screen.findByRole('button', { name: /grabar mi voz/i }));
  await userEvent.click(screen.getByRole('button', { name: /parar de grabar/i }));
  await userEvent.click(screen.getByRole('button', { name: /usar esta grabación/i }));
}

const status = async () =>
  (await getDocFromServer(doc(db, `families/${familyId}/invoices/inv1`))).get('status');

describe('InvoiceDetail voice', () => {
  it('shows a play button for the kid’s voice note, and none without one', async () => {
    await seedInvoice({ voicePath: `families/${familyId}/kids/k1/invoices/inv1/v.webm` });
    const { unmount } = renderDetail();
    expect(await screen.findByRole('button', { name: /escuchar/i })).toBeInTheDocument();
    unmount();
    await seedInvoice();
    renderDetail();
    await screen.findByRole('button', { name: /^aprobar$/i });
    expect(screen.queryByRole('button', { name: /escuchar/i })).toBeNull();
  });

  it('uploads the reply after Return resolves', async () => {
    await seedInvoice();
    renderDetail();
    await recordReply();
    await userEvent.click(screen.getByRole('button', { name: /devolver/i }));
    await waitFor(() => expect(attachVoiceNote).toHaveBeenCalledTimes(1));
    expect(await status()).toBe('returned');
    expect(vi.mocked(attachVoiceNote).mock.calls[0]![1]).toMatchObject({
      familyId, kidId: 'k1', invoiceId: 'inv1', field: 'parentVoicePath',
    });
  });

  it('uploads the reply after Counter resolves', async () => {
    await seedInvoice();
    renderDetail();
    await recordReply();
    await userEvent.type(screen.getByLabelText(/otro monto/i), '3000');
    await userEvent.click(screen.getByRole('button', { name: /contraofertar/i }));
    await waitFor(() => expect(attachVoiceNote).toHaveBeenCalledTimes(1));
    expect(await status()).toBe('countered');
  });

  it('keeps the invoice returned and offers a retry when the reply upload fails', async () => {
    await seedInvoice();
    vi.mocked(attachVoiceNote).mockRejectedValueOnce(new Error('offline'));
    renderDetail();
    await recordReply();
    await userEvent.click(screen.getByRole('button', { name: /devolver/i }));
    const retry = await screen.findByRole('button', { name: /reintentar respuesta de voz/i });
    expect(await status()).toBe('returned');
    await userEvent.click(retry);
    await waitFor(() => expect(attachVoiceNote).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /reintentar respuesta de voz/i })).toBeNull());
  });

  it('returns with no recording exactly as before', async () => {
    await seedInvoice();
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: /devolver/i }));
    await waitFor(async () => expect(await status()).toBe('returned'), { timeout: 5000 });
    expect(attachVoiceNote).not.toHaveBeenCalled();
  });
});
