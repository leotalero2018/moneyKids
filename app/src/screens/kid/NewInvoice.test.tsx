import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  collection, doc, getDocsFromServer, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../../test/emulator.js';
import { KidSessionProvider } from '../../kid/KidSessionContext.js';
import { amountClips } from '../../voice/amountClips.js';
import { VoiceProvider, type VoicePlayer } from '../../voice/VoiceContext.js';
import { NewInvoice } from './NewInvoice.js';
import { uploadInvoicePhoto } from '../../lib/photos.js';

// jsdom has no image encoder, so a real upload cannot run here: the upload is
// stubbed, and tests that need a stored photo attach its path directly
vi.mock('../../lib/photos.js', async (orig) => {
  const actual = await orig<typeof import('../../lib/photos.js')>();
  return { ...actual, uploadInvoicePhoto: vi.fn(async () => 'stub') };
});

const familyId = 'famNew';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });
afterEach(() => { vi.unstubAllGlobals(); });

async function seedKid(birthYear: number): Promise<string> {
  await signInTestParent('newparent');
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
  // separate write: isFamilyParent() uses exists(), which cannot see a member
  // doc created in the same batch
  await setDoc(doc(parentFb.db, `families/${familyId}/activities/act1`), {
    titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: 'Léelo con un adulto', descriptionEn: 'Read it with an adult',
    suggestedPrice: 5000, category: 'learn', repeatable: true, active: true,
    createdBy: uid, createdAt: serverTimestamp(),
  });
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

function renderNew(search = '', player?: VoicePlayer) {
  const page = <KidSessionProvider><NewInvoice /></KidSessionProvider>;
  return render(
    <MemoryRouter initialEntries={[`/kid/new${search}`]}>
      {player
        ? <VoiceProvider player={player} manifestUrl="/voice/manifest.json">{page}</VoiceProvider>
        : page}
    </MemoryRouter>,
  );
}

/**
 * The builder advances as soon as Firestore assigns an id locally, which is
 * what makes offline drafting work — so a test that wants to act on the
 * SERVER copy has to wait for it to arrive first.
 */
async function waitForServerDraft(): Promise<string> {
  let id: string | undefined;
  await waitFor(async () => {
    const all = await invoices();
    expect(all.size).toBe(1);
    id = all.docs[0]!.id;
  }, { timeout: 5000 });
  return id!;
}

async function invoices() {
  // constrained by kidId: rules do not filter queries, so an unconstrained
  // list from a kid session is denied outright rather than trimmed
  return getDocsFromServer(query(
    collection(kidBundle().db, `families/${familyId}/invoices`),
    where('kidId', '==', 'k1'),
  ));
}

describe('NewInvoice at 8-12', () => {
  it('creates a draft from a free-form idea with the kid’s own price', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    // free-form: the kid picks the pillar, writes the words, names the price
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Ordené mi cuarto');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '4000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await waitFor(async () => {
      const all = await invoices();
      expect(all.size).toBe(1);
      expect(all.docs[0]!.get('status')).toBe('draft');
      expect(all.docs[0]!.get('description')).toBe('Ordené mi cuarto');
      expect(all.docs[0]!.get('requestedAmount')).toBe(4000);
      expect(all.docs[0]!.get('activityId')).toBeNull();
      expect(all.docs[0]!.get('category')).toBe('help'); // the picked pillar
    }, { timeout: 5000 });
  });

  it('prefills price and activity when it came from the board', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew('?activity=act1');
    // the suggested price is a starting point the kid can change
    await waitFor(() => expect(screen.getByLabelText(/cuánto/i)).toHaveValue('5000'));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Leí El principito');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await waitFor(async () => {
      const all = await invoices();
      expect(all.docs[0]!.get('activityId')).toBe('act1');
    }, { timeout: 5000 });
  });

  it('will not save without a description or with an unparseable price', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /guardar/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'algo');
    await userEvent.type(screen.getByLabelText(/cuánto/i), 'abc');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((await invoices()).size).toBe(0);
  });
});

describe('NewInvoice at 5-8', () => {
  it('free-form: pillar pictures, then three coin piles, no typing', async () => {
    await signInTestKid(await seedKid(2020)); // age 6
    renderNew();
    await waitFor(() => expect(screen.queryByLabelText(/cuánto/i)).toBeNull());
    expect(await screen.findByRole('button', { name: /aprender/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ayudar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ideas/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /valentía/i }));
    // COP defaults: 2000 / 5000 / 10000
    await screen.findByRole('button', { name: /2[.,]?000/ });
    const medium = screen.getByRole('button', { name: /5[.,]?000/ });
    expect(screen.getByRole('button', { name: /10[.,]?000/ })).toBeInTheDocument();
    expect(screen.queryByTestId('price-choice')).toBeNull();
    await userEvent.click(medium);
    await userEvent.click(screen.getByRole('button', { name: /siguiente/i }));
    await waitFor(async () => {
      const all = await invoices();
      expect(all.size).toBe(1);
      expect(all.docs[0]!.get('requestedAmount')).toBe(5000);
      expect(all.docs[0]!.get('description')).toMatch(/valentía/i);
      expect(all.docs[0]!.get('category')).toBe('courage');
    }, { timeout: 5000 });
  });

  it('uses the family’s own coin piles', async () => {
    const code = await seedKid(2020);
    await updateDoc(doc(parentFb.db, 'families', familyId), {
      coinPiles: { small: 1000, medium: 4000, big: 7000 },
    });
    await signInTestKid(code);
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    expect(await screen.findByRole('button', { name: /4[.,]?000/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /7[.,]?000/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /10[.,]?000/ })).toBeNull();
  });

  it('tapping a pile speaks its amount', async () => {
    await signInTestKid(await seedKid(2020));
    const play = vi.fn<(urls: string[]) => Promise<void>>(async () => {});
    const realFetch = globalThis.fetch;
    const ids = ['new_pick_activity', 'new_pick_price', 'pile_medium', 'cheer_generic', 'n5', 'thousand',
      'cur_COP_many', 'cur_COP_one'];
    const manifest = Object.fromEntries(ids.map((id) => [`es/${id}`, `voice/es/${id}.mp3`]));
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); }, clear: () => data.clear(),
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
      String(input).endsWith('/voice/manifest.json')
        ? { ok: true, json: async () => manifest } : realFetch(input, init))));
    renderNew('', { play, stop: vi.fn() });
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    await userEvent.click(await screen.findByRole('button', { name: /5[.,]?000/ }));
    await waitFor(() => expect(play).toHaveBeenCalledWith(
      ['pile_medium', ...amountClips(5000, 'COP', 'es')!].map((id) => `/voice/es/${id}.mp3`)));
  });

  it('free-form: a back arrow returns from the piles to the pillars', async () => {
    await signInTestKid(await seedKid(2020));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^volver$/i }));
    expect(await screen.findByRole('button', { name: /ayudar/i })).toBeInTheDocument();
  });

  it('a missing activity shows an error and a way home, not dead piles', async () => {
    await signInTestKid(await seedKid(2020));
    renderNew('?activity=nope');
    expect(await screen.findByRole('link', { name: /volver al inicio/i })).toHaveAttribute('href', '/kid');
    expect(screen.queryByRole('button', { name: /2[.,]?000/ })).toBeNull();
  });

  it('visiting the same activity twice reuses the one draft', async () => {
    await signInTestKid(await seedKid(2020));
    const first = renderNew('?activity=act1');
    await userEvent.click(await screen.findByRole('button', { name: /lo hice/i }));
    await waitForServerDraft();
    await screen.findByRole('button', { name: /enviar/i });
    first.unmount();
    renderNew('?activity=act1');
    await screen.findByRole('button', { name: /enviar/i });
    expect((await invoices()).size).toBe(1);
  });

  it('from an activity: shows what and how much, and drafts nothing until the kid confirms', async () => {
    await signInTestKid(await seedKid(2020));
    renderNew('?activity=act1');
    // a tile tapped by accident must not leave an empty draft behind
    const confirm = await screen.findByRole('button', { name: /lo hice/i });
    expect(screen.getByText('Lee un libro')).toBeInTheDocument();
    expect(screen.getAllByText(/5[.,]000/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /valentía/i })).toBeNull();
    expect((await invoices()).size).toBe(0);

    await userEvent.click(confirm);
    await waitFor(async () => {
      const all = await invoices();
      expect(all.size).toBe(1);
      expect(all.docs[0]!.get('requestedAmount')).toBe(5000);
      expect(all.docs[0]!.get('activityId')).toBe('act1');
      expect(all.docs[0]!.get('category')).toBe('learn');
      // the activity's own name, not the pillar's
      expect(all.docs[0]!.get('description')).toBe('Lee un libro');
    }, { timeout: 5000 });
    expect(await screen.findByRole('button', { name: /enviar/i })).toBeDisabled();
  });

  it('free-form: a pillar that has activities offers them before the coin piles', async () => {
    await signInTestKid(await seedKid(2020));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /aprender/i }));
    const option = await screen.findByRole('link', { name: 'Lee un libro' });
    expect(option).toHaveAttribute('href', '/kid/new?activity=act1');
    // words as well as a picture: the title and the parent's description
    expect(within(option).getByRole('heading', { name: 'Lee un libro' })).toBeInTheDocument();
    expect(within(option).getByText('Léelo con un adulto')).toBeInTheDocument();
    expect(option).toHaveAttribute('data-speak', 'Lee un libro. Léelo con un adulto');
    // the back arrow says what it does, in words too
    expect(within(screen.getByRole('button', { name: /^volver$/i })).getByText('Volver')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /2[.,]?000/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /otra cosa/i }));
    expect(await screen.findByRole('button', { name: /2[.,]?000/ })).toBeInTheDocument();
  });

  it('cannot save before a pile is picked, and says which pile is picked', async () => {
    await signInTestKid(await seedKid(2020));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    const medium = await screen.findByRole('button', { name: /5[.,]?000/ });
    expect(screen.getByRole('button', { name: /siguiente/i })).toBeDisabled();
    expect(medium).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(medium);
    expect(medium).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /siguiente/i })).toBeEnabled();
  });
});

describe('sending from the builder', () => {
  it('saves a draft, then sends it with its event', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Ordené mi cuarto');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '4000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));

    // the draft exists and the send button appears only now, because photos
    // and sending both need an invoice that has reached the server
    await waitForServerDraft();
    await userEvent.click(await screen.findByRole('button', { name: /enviar/i }));
    await waitFor(async () => {
      const all = await invoices();
      expect(all.size).toBe(1);
      expect(all.docs[0]!.get('status')).toBe('sent');
      expect(all.docs[0]!.get('eventCount')).toBe(1);
    }, { timeout: 5000 });
  });

  it('a 5-8 invoice cannot be sent until a photo has synced', async () => {
    await signInTestKid(await seedKid(2020)); // age 6
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    await userEvent.click(await screen.findByRole('button', { name: /2[.,]?000/ }));
    await userEvent.click(screen.getByRole('button', { name: /siguiente/i }));

    // at this age the kid typed nothing, so with no photo there is nothing
    // for a parent to review — the send button stays disabled and says why
    const send = await screen.findByRole('button', { name: /enviar/i });
    expect(send).toBeDisabled();
    expect(screen.getByText(/agrega una foto/i)).toBeInTheDocument();

    // once a photo is attached, sending unlocks. Attach it the way the app
    // does — a kid may edit photoPaths on their own draft — rather than
    // overwriting the document through the admin path, which would race with
    // the still-pending create and clobber it
    const id = await waitForServerDraft();
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      photoPaths: [`families/${familyId}/kids/k1/invoices/${id}/p0.jpg`],
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled(), { timeout: 5000 });
  });

  it('a 5-8 invoice can be sent with only a voice note', async () => {
    await signInTestKid(await seedKid(2020)); // age 6
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /valentía/i }));
    await userEvent.click(await screen.findByRole('button', { name: /2[.,]?000/ }));
    await userEvent.click(screen.getByRole('button', { name: /siguiente/i }));
    expect(await screen.findByRole('button', { name: /enviar/i })).toBeDisabled();

    const id = await waitForServerDraft();
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      voicePath: `families/${familyId}/kids/k1/invoices/${id}/voice-1.webm`,
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled(), { timeout: 5000 });
  });

  it('an 8-12 invoice can be sent without a photo, because it has words', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Ordené mi cuarto');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '4000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    expect(await screen.findByRole('button', { name: /enviar/i })).toBeEnabled();
  });
});

describe('InvoicePhotos', () => {
  it('lists a photo with a remove control, and removing detaches it', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Con foto');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await screen.findByRole('button', { name: /agregar foto/i });

    // the upload itself needs a real browser (jsdom has no image encoder), so
    // attach a path the way a finished upload would and prove the removal
    const id = await waitForServerDraft();
    const path = `families/${familyId}/kids/k1/invoices/${id}/seeded.jpg`;
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      photoPaths: [path],
    });
    await userEvent.click(await screen.findByRole('button', { name: /quitar/i }));
    await waitFor(async () => {
      const after = await invoices();
      expect(after.docs[0]!.get('photoPaths')).toEqual([]);
    }, { timeout: 5000 });
  });

  it('add photo acts on the first tap, like the microphone beside it', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Foto de una vez');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    const add = await screen.findByRole('button', { name: /agregar foto/i });
    // its caption is on screen; a read-first tap here felt like a broken camera
    expect(add.closest('[data-read-first="off"]')).not.toBeNull();
  });

  it('stops offering the add button at the 8-photo cap', async () => {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Ocho fotos');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await screen.findByRole('button', { name: /agregar foto/i });

    const id = await waitForServerDraft();
    const paths = Array.from({ length: 8 }, (_, i) =>
      `families/${familyId}/kids/k1/invoices/${id}/p${i}.jpg`);
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      photoPaths: paths,
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /agregar foto/i })).toBeDisabled());
    expect(screen.getByText(/8\/8/)).toBeInTheDocument();
  });

  async function draftWithPhotos(): Promise<string> {
    await signInTestKid(await seedKid(2016));
    renderNew();
    await userEvent.click(await screen.findByRole('button', { name: /ayudar/i }));
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Galería');
    await userEvent.type(screen.getByLabelText(/cuánto/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await screen.findByRole('button', { name: /agregar foto/i });
    return waitForServerDraft();
  }

  it('offers the gallery next to the camera, on the first tap too', async () => {
    await draftWithPhotos();
    const gallery = screen.getByRole('button', { name: /galería/i });
    expect(gallery.closest('[data-read-first="off"]')).not.toBeNull();
    // the camera button still opens the camera; the gallery input never forces it
    expect(screen.getByTestId('camera-input')).toHaveAttribute('capture', 'environment');
    const input = screen.getByTestId('gallery-input');
    expect(input).not.toHaveAttribute('capture');
    expect(input).toHaveAttribute('multiple');
    expect(input).toHaveAttribute('accept', 'image/*');
  });

  it('uploads several photos picked from the gallery, never past the 8-photo cap', async () => {
    const id = await draftWithPhotos();
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      photoPaths: Array.from({ length: 6 }, (_, i) => `families/${familyId}/kids/k1/invoices/${id}/p${i}.jpg`),
    });
    await screen.findByText(/6\/8/);
    vi.mocked(uploadInvoicePhoto).mockClear();
    const files = ['a', 'b', 'c'].map((n) => new File([n], `${n}.jpg`, { type: 'image/jpeg' }));
    await userEvent.upload(screen.getByTestId('gallery-input'), files);
    await waitFor(() => expect(vi.mocked(uploadInvoicePhoto)).toHaveBeenCalledTimes(2));
    expect(vi.mocked(uploadInvoicePhoto).mock.calls.map(([, a]) => a.file.name)).toEqual(['a.jpg', 'b.jpg']);
    expect(await screen.findByText(/máximo|8 fotos/i)).toBeInTheDocument();
  });

  it('turns the gallery off at the cap too', async () => {
    const id = await draftWithPhotos();
    await updateDoc(doc(kidBundle().db, `families/${familyId}/invoices/${id}`), {
      photoPaths: Array.from({ length: 8 }, (_, i) => `families/${familyId}/kids/k1/invoices/${id}/p${i}.jpg`),
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /galería/i })).toBeDisabled());
  });
});

describe('started from the map', () => {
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
  const renderFromMap = (search: string) => render(
    <MemoryRouter initialEntries={['/before', `/kid/new${search}`]} initialIndex={1}>
      <KidSessionProvider>
        <Routes>
          <Route path="/kid/new" element={<NewInvoice />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </KidSessionProvider>
    </MemoryRouter>,
  );

  it('sending goes back to the map, saying something was just sent', async () => {
    await signInTestKid(await seedKid(2016));
    renderFromMap('?activity=act1&from=map');
    await screen.findByTestId('activity-head');
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Leí un cuento');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await waitForServerDraft();
    await userEvent.click(await screen.findByRole('button', { name: /enviar/i }));
    expect(await screen.findByTestId('where', {}, { timeout: 5000 })).toHaveTextContent('/kid/map {"justSent":true}');
    // the phone's back button must not reopen the form of what was just sent
    await userEvent.click(screen.getByRole('button', { name: 'atrás' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/before null');
  });

  it('started anywhere else, sending still goes to the list', async () => {
    await signInTestKid(await seedKid(2016));
    renderFromMap('?activity=act1');
    await screen.findByTestId('activity-head');
    await userEvent.type(screen.getByLabelText(/qué hiciste/i), 'Leí un cuento');
    await userEvent.click(screen.getByRole('button', { name: /guardar/i }));
    await waitForServerDraft();
    await userEvent.click(await screen.findByRole('button', { name: /enviar/i }));
    expect(await screen.findByTestId('where', {}, { timeout: 5000 })).toHaveTextContent('/kid/invoices null');
  });

  it('5-8: an activity picked under a pillar keeps the way back', async () => {
    await signInTestKid(await seedKid(2020));
    renderFromMap('?from=map');
    await userEvent.click(await screen.findByRole('button', { name: /aprender/i }));
    expect(await screen.findByRole('link', { name: 'Lee un libro' }))
      .toHaveAttribute('href', '/kid/new?activity=act1&from=map');
  });
});
