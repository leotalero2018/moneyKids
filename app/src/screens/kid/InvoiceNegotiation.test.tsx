import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { collection, doc, getDocFromServer, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { InvoiceNegotiation } from './InvoiceNegotiation.js';
import { attachVoiceNote } from '../../lib/voiceNotes.js';

vi.mock('../../lib/voiceNotes.js', async (orig) => {
  const actual = await orig<typeof import('../../lib/voiceNotes.js')>();
  return { ...actual, attachVoiceNote: vi.fn(actual.attachVoiceNote) };
});

vi.mock('firebase/storage', async (orig) => {
  const actual = await orig<typeof import('firebase/storage')>();
  return {
    ...actual,
    getDownloadURL: vi.fn(async () => 'http://localhost/reply.webm'),
    // Storage cannot run under jsdom; a delete of an invoice's files succeeds
    deleteObject: vi.fn(async () => undefined),
  };
});

const familyId = 'famNeg';

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { vi.unstubAllGlobals(); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });

async function seedFamily(): Promise<string> {
  await signInTestParent('negparent');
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
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

async function seedCountered(counterAmount: number): Promise<void> {
  const code = await seedFamily();
  await seedDoc(`families/${familyId}/invoices/inv1`, {
    kidId: 'k1', activityId: null, description: 'Leí un libro', photoPaths: [],
    status: 'countered', requestedAmount: 8000, eventCount: 2, createdAt: new Date(),
    counterOffer: {
      amount: counterAmount, note: 'un poco menos',
      parentId: parentFb.auth.currentUser!.uid, at: new Date(),
    },
  });
  await signInTestKid(code);
}

function renderNegotiation() {
  return render(
    <MemoryRouter initialEntries={['/kid/invoice/inv1']}>
      <KidSessionProvider>
        <Routes>
          <Route path="/kid/invoice/:invoiceId" element={<InvoiceNegotiation />} />
        </Routes>
      </KidSessionProvider>
    </MemoryRouter>,
  );
}

describe('InvoiceNegotiation', () => {
  it('a never-sent draft says what it is, where it stands, the way back, and "send" (not "send again")', async () => {
    const code = await seedFamily();
    await seedDoc(`families/${familyId}/activities/act1`, {
      titleEs: 'Lee un libro y cuéntamelo', titleEn: 'Read a book', descriptionEs: '', descriptionEn: '',
      suggestedPrice: 5000, category: 'learn', icon: 'book', repeatable: true, active: true,
      createdBy: 'p', createdAt: new Date(),
    });
    await seedDoc(`families/${familyId}/invoices/inv1`, {
      kidId: 'k1', activityId: 'act1', category: 'learn', description: 'Aprender', photoPaths: [],
      status: 'draft', requestedAmount: 5000, eventCount: 0, createdAt: new Date(),
    });
    await signInTestKid(code);
    renderNegotiation();
    expect(await screen.findByRole('button', { name: /enviar a mamá o papá/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /otra vez/i })).toBeNull();
    expect(await screen.findByText('Lee un libro y cuéntamelo')).toBeInTheDocument();
    expect(screen.getByText(/sin enviar/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /mis facturas/i })).toHaveAttribute('href', '/kid/invoices');
    // the pillar's bare name is not an explanation: the box starts empty
    expect(screen.getByLabelText(/explica/i)).toHaveValue('');
  });

  it('shows both amounts so the choice is legible', async () => {
    await seedCountered(5000);
    renderNegotiation();
    await waitFor(() => expect(screen.getByTestId('asked')).toHaveTextContent(/8[.,]?000/));
    expect(screen.getByTestId('offered')).toHaveTextContent(/5[.,]?000/);
    expect(screen.getByText(/un poco menos/)).toBeInTheDocument();
  });

  it('accepting approves at the parent’s amount and credits the balance', async () => {
    const store = new Map<string, string>([['mk.celebrated.famNeg.k1', '[]']]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    });
    await seedCountered(5000);
    renderNegotiation();
    await userEvent.click(await screen.findByRole('button', { name: /aceptar/i }));
    await waitFor(async () => {
      const snap = await getDocFromServer(doc(kidBundle().db, `families/${familyId}/invoices/inv1`));
      expect(snap.get('status')).toBe('approved');
      // strictly the counter amount, never the kid's original ask
      expect(snap.get('approvedAmount')).toBe(5000);
    }, { timeout: 5000 });
    expect((await getDocFromServer(doc(kidBundle().db, `families/${familyId}/kids/k1`)))
      .get('spendableBalance')).toBe(5000);
    expect(await screen.findByTestId('celebrate')).toBeInTheDocument();
    // home must not celebrate this one again
    await waitFor(() => expect(JSON.parse(store.get('mk.celebrated.famNeg.k1')!)).toEqual(['inv1']));
  });

  it('revising and resending keeps the kid’s own price', async () => {
    await seedCountered(5000);
    renderNegotiation();
    await userEvent.clear(await screen.findByLabelText(/explica/i));
    await userEvent.type(screen.getByLabelText(/explica/i), 'Me tomó tres días');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));
    await waitFor(async () => {
      const snap = await getDocFromServer(doc(kidBundle().db, `families/${familyId}/invoices/inv1`));
      expect(snap.get('status')).toBe('sent');
      expect(snap.get('description')).toBe('Me tomó tres días');
      expect(snap.get('requestedAmount')).toBe(8000); // unchanged ask
    }, { timeout: 5000 });
  });

  it('a returned invoice offers edit-and-resend, with nothing to accept', async () => {
    // the history screen links draft, returned AND countered invoices here,
    // so this screen is where a kid finishes any unsent one
    const code = await seedFamily();
    await seedDoc(`families/${familyId}/invoices/inv1`, {
      kidId: 'k1', activityId: null, description: 'muy corto', photoPaths: [],
      status: 'returned', requestedAmount: 4000, eventCount: 2, createdAt: new Date(),
    });
    await signInTestKid(code);
    renderNegotiation();
    await waitFor(() => expect(screen.getByTestId('asked')).toHaveTextContent(/4[.,]?000/));
    expect(screen.queryByRole('button', { name: /aceptar/i })).toBeNull();
    expect(screen.queryByTestId('offered')).toBeNull();

    await userEvent.clear(screen.getByLabelText(/explica/i));
    await userEvent.type(screen.getByLabelText(/explica/i), 'Ahora con detalles');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));
    await waitFor(async () => {
      const snap = await getDocFromServer(doc(kidBundle().db, `families/${familyId}/invoices/inv1`));
      expect(snap.get('status')).toBe('sent');
      expect(snap.get('description')).toBe('Ahora con detalles');
    }, { timeout: 5000 });
  });

  it('Accept and Send again wait while a voice upload is in flight', async () => {
    await seedCountered(5000);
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
    vi.stubGlobal('MediaRecorder', Rec);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => ({ getTracks: () => [] }) }, configurable: true,
    });
    let finish!: (p: string) => void;
    vi.mocked(attachVoiceNote).mockImplementationOnce(
      () => new Promise<string>((r) => { finish = r; }));
    renderNegotiation();
    await userEvent.click(await screen.findByRole('button', { name: /grabar mi voz/i }));
    await userEvent.click(screen.getByRole('button', { name: /parar de grabar/i }));
    await userEvent.click(screen.getByRole('button', { name: /usar esta grabación/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /aceptar/i })).toBeDisabled());
    expect(screen.getByRole('button', { name: /enviar otra vez/i })).toBeDisabled();
    await act(async () => { finish('x'); });
    await waitFor(() => expect(screen.getByRole('button', { name: /aceptar/i })).toBeEnabled());
    expect(screen.getByRole('button', { name: /enviar otra vez/i })).toBeEnabled();
  });

  describe('parent voice reply', () => {
    const path = 'families/famNeg/kids/k1/invoices/inv1/reply.webm';
    const play = vi.fn(async () => undefined);
    async function seedReturned(ageYear = 2018) {
      const code = await seedFamily();
      await seedDoc(`families/${familyId}/kids/k1`, {
        name: 'Mia', birthYear: ageYear, deductionsEnabled: false,
        spendableBalance: 0, savingsBalance: 0,
      });
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'returned', requestedAmount: 4000, eventCount: 2, createdAt: new Date(),
        parentVoicePath: path, parentVoiceEvent: 2,
      });
      await signInTestKid(code);
    }
    beforeEach(() => {
      play.mockClear();
      const mem = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => { mem.set(k, v); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
      });
      vi.stubGlobal('Audio', class { play = play; pause() {} onended = null; });
    });

    it('shows the pig and a big play button; 5-8 plays once and a remount stays quiet', async () => {
      await seedReturned(new Date().getFullYear() - 6);
      const first = renderNegotiation();
      expect(await screen.findByRole('button', { name: /mensaje de tu mamá/i })).toBeInTheDocument();
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(localStorage.getItem(`mk.heard.inv1:${path}`)).not.toBeNull());
      first.unmount();
      renderNegotiation();
      await screen.findByRole('button', { name: /escuchar/i });
      await waitFor(() => expect(screen.getByRole('button', { name: /escuchar/i })).toBeEnabled());
      expect(play).toHaveBeenCalledTimes(1);
    });

    it('a changed reply auto-plays again in 5-8', async () => {
      await seedReturned(new Date().getFullYear() - 6);
      renderNegotiation();
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'returned', requestedAmount: 4000, eventCount: 2, createdAt: new Date(),
        parentVoicePath: 'families/famNeg/kids/k1/invoices/inv1/reply2.webm',
        parentVoiceEvent: 2,
      });
      await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    });

    it('a stale reply (eventCount moved on) is not the message: status line instead', async () => {
      await seedReturned(new Date().getFullYear() - 6);
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'returned', requestedAmount: 4000, eventCount: 4, createdAt: new Date(),
        parentVoicePath: path, parentVoiceEvent: 2,
      });
      renderNegotiation();
      await screen.findByRole('button', { name: /enviar otra vez/i });
      expect(screen.queryByRole('button', { name: /mensaje de tu mamá/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /escuchar/i })).toBeNull();
      expect(localStorage.getItem(`mk.heard.inv1:${path}`)).toBeNull();
    });

    it('a legacy reply with no parentVoiceEvent is not current', async () => {
      await seedReturned(new Date().getFullYear() - 6);
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'returned', requestedAmount: 4000, eventCount: 2, createdAt: new Date(),
        parentVoicePath: path,
      });
      renderNegotiation();
      await screen.findByRole('button', { name: /enviar otra vez/i });
      expect(screen.queryByRole('button', { name: /mensaje de tu mamá/i })).toBeNull();
    });

    it('9-year-olds get the button but no auto-play', async () => {
      await seedReturned(new Date().getFullYear() - 9);
      renderNegotiation();
      await waitFor(() => expect(screen.getByRole('button', { name: /escuchar/i })).toBeEnabled());
      expect(play).not.toHaveBeenCalled();
      expect(localStorage.getItem(`mk.heard.inv1:${path}`)).toBeNull();
    });
  });

  describe('taking back an invoice sent by mistake', () => {
    const ev = (from: string, to: string) => ({
      from, to, actorUid: 'x', at: new Date(), note: '', kidId: 'k1',
      ...(to === 'sent' ? { requestedAmount: 5000 } : {}),
    });

    async function seedSent(history: [string, string][]): Promise<void> {
      const code = await seedFamily();
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, category: 'learn', description: 'Leí un libro', photoPaths: [],
        status: 'sent', requestedAmount: 5000, eventCount: history.length, createdAt: new Date(),
      });
      for (const [i, [from, to]] of history.entries()) {
        await seedDoc(`families/${familyId}/invoices/inv1/events/e${i + 1}`, ev(from, to));
      }
      await signInTestKid(code);
    }

    function renderWithList() {
      return render(
        <MemoryRouter initialEntries={['/kid/invoice/inv1']}>
          <KidSessionProvider>
            <Routes>
              <Route path="/kid/invoice/:invoiceId" element={<InvoiceNegotiation />} />
              <Route path="/kid/invoices" element={<p>lista de facturas</p>} />
            </Routes>
          </KidSessionProvider>
        </MemoryRouter>,
      );
    }

    it('Editar brings it back to a draft the kid can change, with photos and voice', async () => {
      await seedSent([['draft', 'sent']]);
      renderNegotiation();
      expect(await screen.findByText(/sin querer/i)).toBeInTheDocument();
      await userEvent.click(await screen.findByRole('button', { name: /editar/i }));
      await waitFor(async () => {
        const snap = await getDocFromServer(doc(kidBundle().db, `families/${familyId}/invoices/inv1`));
        expect(snap.get('status')).toBe('draft');
      });
      expect(await screen.findByRole('button', { name: /enviar a mamá o papá/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /agregar foto/i })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /editar/i })).toBeNull();
    });

    it('Borrar asks once, then deletes it and goes back to the list', async () => {
      await seedSent([['draft', 'sent']]);
      renderWithList();
      await userEvent.click(await screen.findByRole('button', { name: /^.*borrar$/i }));
      expect(screen.getByText(/¿borrar esta factura\?/i)).toBeInTheDocument();
      // "No" keeps everything as it was
      await userEvent.click(screen.getByRole('button', { name: /^no$/i }));
      expect(screen.queryByText(/¿borrar esta factura\?/i)).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: /^.*borrar$/i }));
      await userEvent.click(screen.getByRole('button', { name: /sí, borrar/i }));
      expect(await screen.findByText('lista de facturas')).toBeInTheDocument();
      const left = await getDocsFromServer(collection(parentFb.db, `families/${familyId}/invoices`));
      expect(left.docs.map((d) => d.id)).not.toContain('inv1');
    });

    it('never shows the error screen while the delete is on its way', async () => {
      await seedSent([['draft', 'sent']]);
      renderWithList();
      await userEvent.click(await screen.findByRole('button', { name: /^.*borrar$/i }));
      await userEvent.click(screen.getByRole('button', { name: /sí, borrar/i }));
      // the local delete lands before the server confirms it: no "algo salió mal"
      await waitFor(() => expect(screen.queryByText(/algo salió mal/i)).toBeNull());
      expect(await screen.findByText('lista de facturas')).toBeInTheDocument();
    });

    it('a plain draft can be deleted too', async () => {
      const code = await seedFamily();
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'draft', requestedAmount: 5000, eventCount: 0, createdAt: new Date(),
      });
      await signInTestKid(code);
      renderWithList();
      await userEvent.click(await screen.findByRole('button', { name: /^.*borrar$/i }));
      await userEvent.click(screen.getByRole('button', { name: /sí, borrar/i }));
      expect(await screen.findByText('lista de facturas')).toBeInTheDocument();
    });

    it('offers neither once the parent has answered it', async () => {
      await seedSent([['draft', 'sent'], ['sent', 'returned'], ['returned', 'sent']]);
      renderNegotiation();
      expect(await screen.findByText('Leí un libro')).toBeInTheDocument();
      // give the latest-event read a moment to land
      await new Promise((r) => setTimeout(r, 500));
      expect(screen.queryByRole('button', { name: /editar/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /borrar/i })).toBeNull();
    });

    it('a returned invoice now lets the kid add photos too', async () => {
      const code = await seedFamily();
      await seedDoc(`families/${familyId}/invoices/inv1`, {
        kidId: 'k1', activityId: null, description: 'x', photoPaths: [],
        status: 'returned', requestedAmount: 5000, eventCount: 2, createdAt: new Date(),
      });
      await signInTestKid(code);
      renderNegotiation();
      expect(await screen.findByRole('button', { name: /agregar foto/i })).toBeInTheDocument();
      // deleting is for invoices the parent never answered
      expect(screen.queryByRole('button', { name: /borrar/i })).toBeNull();
    });
  });
});

describe('InvoiceNegotiation opened from the map', () => {
  function Where() {
    const { pathname, state } = useLocation();
    const navigate = useNavigate();
    return (
      <>
        <p data-testid="where">{`${pathname} ${JSON.stringify(state)}`}</p>
        <button type="button" onClick={() => navigate(-1)}>atrás</button>
      </>
    );
  }
  async function openFromMap(status: string, search = '?from=map') {
    const code = await seedFamily();
    await seedDoc(`families/${familyId}/invoices/inv1`, {
      kidId: 'k1', activityId: null, category: 'help', description: 'Ordené mi cuarto', photoPaths: [],
      status, requestedAmount: 4000, eventCount: status === 'draft' ? 0 : 2, createdAt: new Date(),
    });
    await signInTestKid(code);
    render(
      <MemoryRouter initialEntries={['/before', `/kid/invoice/inv1${search}`]} initialIndex={1}>
        <KidSessionProvider>
          <Routes>
            <Route path="/kid/invoice/:invoiceId" element={<InvoiceNegotiation />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </KidSessionProvider>
      </MemoryRouter>,
    );
    await screen.findByTestId('asked');
  }

  it('the back link goes to the map', async () => {
    await openFromMap('draft');
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute('href', '/kid/map');
    expect(screen.queryByRole('link', { name: /mis facturas/i })).toBeNull();
  });

  it.each(['draft', 'returned'])('sending a %s goes back to the map', async (status) => {
    await openFromMap(status);
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));
    expect(await screen.findByTestId('where', {}, { timeout: 5000 })).toHaveTextContent('/kid/map {"justSent":true}');
    await userEvent.click(screen.getByRole('button', { name: 'atrás' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/before null');
  });

  it('deleting a draft goes back to the map, with nothing sent', async () => {
    await openFromMap('draft');
    await userEvent.click(screen.getByRole('button', { name: /^.*borrar$/i }));
    await userEvent.click(screen.getByRole('button', { name: /sí, borrar/i }));
    expect(await screen.findByTestId('where', {}, { timeout: 5000 })).toHaveTextContent('/kid/map null');
  });

  it('opened anywhere else, a resend stays on the invoice', async () => {
    await openFromMap('returned', '');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));
    expect(await screen.findByText(/⏳/)).toBeInTheDocument();
    expect(screen.queryByTestId('where')).toBeNull();
  });
});

describe('InvoiceNegotiation at 5-8: something to review before it can be sent', () => {
  async function openYoung(extra: Record<string, unknown>) {
    const code = await seedFamily();
    await seedDoc(`families/${familyId}/kids/k1`, {
      name: 'Mia', birthYear: 2020, ageModeOverride: '5-8', deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
    await seedDoc(`families/${familyId}/invoices/inv1`, {
      kidId: 'k1', activityId: null, category: 'help', description: 'Cocina algo', photoPaths: [],
      status: 'draft', requestedAmount: 4000, eventCount: 0, createdAt: new Date(), ...extra,
    });
    await signInTestKid(code);
    renderNegotiation();
    await screen.findByTestId('asked');
  }

  it('an empty draft cannot be sent, and says what is missing', async () => {
    await openYoung({});
    expect(screen.getByRole('button', { name: /enviar/i })).toBeDisabled();
    expect(screen.getByText(/agrega una foto/i)).toBeInTheDocument();
  });

  it.each([
    ['a photo', { photoPaths: [`families/${familyId}/kids/k1/invoices/inv1/a.jpg`] }],
    ['a voice note', { voicePath: `families/${familyId}/kids/k1/invoices/inv1/v.webm` }],
  ])('with %s it can', async (_what, extra) => {
    await openYoung(extra);
    await waitFor(() => expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled());
  });
});
