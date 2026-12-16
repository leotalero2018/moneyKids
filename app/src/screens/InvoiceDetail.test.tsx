import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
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

async function seedInvoice(extra: { [k: string]: string } = {}) {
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

  const prev = `families/${familyId}/kids/k1/invoices/inv1/old.webm`;

  it('uploads the reply only after Return resolved, with the right args', async () => {
    await seedInvoice({ parentVoicePath: prev });
    const seen: string[] = [];
    vi.mocked(attachVoiceNote).mockImplementation(async () => {
      seen.push(await status());
      return 'p';
    });
    renderDetail();
    await recordReply();
    await userEvent.click(screen.getByRole('button', { name: /devolver/i }));
    await waitFor(() => expect(attachVoiceNote).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(seen).toEqual(['returned']));
    const args = vi.mocked(attachVoiceNote).mock.calls[0]![1];
    expect(args).toMatchObject({
      familyId, kidId: 'k1', invoiceId: 'inv1', field: 'parentVoicePath', previous: prev,
      eventCount: expect.any(Number),
    });
    expect(args.blob).toBeInstanceOf(Blob);
  });

  it('uploads the reply only after Counter resolved', async () => {
    await seedInvoice();
    const seen: string[] = [];
    vi.mocked(attachVoiceNote).mockImplementation(async () => {
      seen.push(await status());
      return 'p';
    });
    renderDetail();
    await recordReply();
    await userEvent.type(screen.getByLabelText(/otro monto/i), '3000');
    await userEvent.click(screen.getByRole('button', { name: /contraofertar/i }));
    await waitFor(() => expect(attachVoiceNote).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(seen).toEqual(['countered']));
    expect(vi.mocked(attachVoiceNote).mock.calls[0]![1]).toMatchObject({
      kidId: 'k1', field: 'parentVoicePath',
    });
  });

  it('shows an uploading status while pending, and retries with the same blob and args', async () => {
    await seedInvoice({ parentVoicePath: prev });
    vi.mocked(attachVoiceNote).mockRejectedValueOnce(new Error('offline'));
    renderDetail();
    await recordReply();
    await userEvent.click(screen.getByRole('button', { name: /devolver/i }));
    const retry = await screen.findByRole('button', { name: /reintentar respuesta de voz/i });
    expect(await status()).toBe('returned');
    let finish!: (p: string) => void;
    vi.mocked(attachVoiceNote).mockImplementationOnce(
      () => new Promise<string>((r) => { finish = r; }));
    await userEvent.click(retry);
    expect(await screen.findByRole('status')).toHaveTextContent(/subiendo/i);
    await act(async () => { finish('p'); });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('button', { name: /reintentar respuesta de voz/i })).toBeNull();
    const [first, second] = vi.mocked(attachVoiceNote).mock.calls;
    expect(second![1].blob).toBe(first![1].blob);
    expect(second![1]).toMatchObject({
      familyId, kidId: 'k1', invoiceId: 'inv1', field: 'parentVoicePath', previous: prev,
    });
  });

  it('keeps the recording and never uploads when the transition fails', async () => {
    await seedInvoice();
    renderDetail();
    await recordReply();
    // an empty counter amount is rejected before anything is written
    await userEvent.click(screen.getByRole('button', { name: /contraofertar/i }));
    await screen.findByRole('alert');
    expect(attachVoiceNote).not.toHaveBeenCalled();
    expect(screen.getByText(/respuesta de voz lista/i)).toBeInTheDocument();
    expect(await status()).toBe('sent');
  });

  it('discards the recording when the parent approves instead', async () => {
    await seedInvoice();
    renderDetail();
    await recordReply();
    await userEvent.click(screen.getByRole('button', { name: /^aprobar$/i }));
    await waitFor(async () => expect(await status()).toBe('approved'), { timeout: 5000 });
    expect(attachVoiceNote).not.toHaveBeenCalled();
  });

  it('sends the typed message with the approval, as its reason', async () => {
    await seedInvoice();
    renderDetail();
    await userEvent.type(await screen.findByLabelText(/mensaje para el niño/i), '¡Lo contaste con detalle!');
    await userEvent.click(screen.getByRole('button', { name: /^aprobar$/i }));
    await waitFor(async () => expect(await status()).toBe('approved'), { timeout: 5000 });
    const inv = await getDocFromServer(doc(db, `families/${familyId}/invoices/inv1`));
    expect(inv.get('approvalNote')).toBe('¡Lo contaste con detalle!');
  });

  it('returns with no recording exactly as before', async () => {
    await seedInvoice();
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: /devolver/i }));
    await waitFor(async () => expect(await status()).toBe('returned'), { timeout: 5000 });
    expect(attachVoiceNote).not.toHaveBeenCalled();
  });
});

describe('InvoiceDetail reads like a review', () => {
  it('says who sent it, that nothing was attached, and tells the history in words', async () => {
    await seedInvoice();
    await seedDoc(`families/${familyId}/invoices/inv1/events/e1`, {
      from: 'draft', to: 'sent', actorUid: 'kid', requestedAmount: 5000, at: new Date(),
    });
    renderDetail();
    await waitFor(() => expect(screen.getByTestId('review-kid')).toHaveTextContent('Mia'));
    expect(screen.getByText(/sin foto ni voz/i)).toBeInTheDocument();
    expect(await screen.findByText(/mia la envió/i)).toBeInTheDocument();
    expect(screen.queryByText(/draft/)).toBeNull();
    // the counter amount has the currency sign like every other money box
    expect(screen.getByTestId('money-prefix')).toHaveTextContent('$');
  });

  it('a kid taking it back shows in the history, and leaves nothing to decide', async () => {
    await seedDoc(`families/${familyId}/invoices/inv1`, {
      kidId: 'k1', activityId: null, description: 'Leí un libro', photoPaths: [],
      status: 'draft', requestedAmount: 5000, eventCount: 2, createdAt: new Date(),
    });
    await seedDoc(`families/${familyId}/invoices/inv1/events/e1`, {
      from: 'draft', to: 'sent', actorUid: 'kid', requestedAmount: 5000, at: new Date(0),
    });
    await seedDoc(`families/${familyId}/invoices/inv1/events/e2`, {
      from: 'sent', to: 'draft', actorUid: 'kid', at: new Date(),
    });
    renderDetail();
    expect(await screen.findByText(/mia la retiró para corregirla/i)).toBeInTheDocument();
    expect(screen.queryByText(/^draft$/)).toBeNull();
    expect(screen.queryByRole('button', { name: /aprobar/i })).toBeNull();
  });
});


describe('sharing with the other parent', () => {
  const SHARE = { name: /compartir por whatsapp/i };
  const otherParent = () => seedDoc(`families/${familyId}/members/other`, { role: 'parent', displayName: 'Ana' });

  it('offers a WhatsApp message with a link to this invoice', async () => {
    await otherParent();
    await seedInvoice();
    renderDetail();
    const link = await screen.findByRole('link', SHARE);
    const text = new URL(link.getAttribute('href')!).searchParams.get('text');
    expect(text).toContain('Mia envió una factura: Leí un libro');
    expect(text).toContain(`${window.location.origin}/invoice/inv1`);
  });

  it('is not offered when there is no other parent', async () => {
    await seedInvoice();
    renderDetail();
    await screen.findByRole('button', { name: /^aprobar$/i });
    await new Promise((r) => { setTimeout(r, 500); }); // the list of parents has arrived by now
    expect(screen.queryByRole('link', SHARE)).toBeNull();
  });

  it('goes away once the invoice is answered', async () => {
    await otherParent();
    await seedInvoice();
    renderDetail();
    await screen.findByRole('link', SHARE);
    await seedInvoice({ status: 'approved' });
    await waitFor(() => expect(screen.queryByRole('link', SHARE)).toBeNull());
  });
});
