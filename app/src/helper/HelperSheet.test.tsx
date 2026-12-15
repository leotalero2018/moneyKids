import { StrictMode } from 'react';
import { HELPER_DAILY_SESSIONS } from '@money-kids/shared';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { collection, doc, getDocs, setDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from '../lib/callables.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { KidSessionProvider } from '../kid/KidSessionContext.js';
import { HelperButton } from './HelperButton.js';

const h = vi.hoisted(() => ({
  opts: null as null | { onEvent(e: unknown): void; onClose(r: 'ended' | 'error'): void },
  close: vi.fn(),
  acknowledgeTool: vi.fn(),
  connectError: null as unknown,
  gate: null as null | Promise<void>,
  entered: false,
  appendCalls: [] as string[],
  failFlag: 0,
}));

vi.mock('./realtimeClient.js', () => ({
  helperSupported: () => true,
  connectHelper: vi.fn(async (opts: NonNullable<typeof h.opts>) => {
    h.entered = true;
    h.opts = opts;
    if (h.gate) await h.gate;
    if (h.connectError) throw h.connectError;
    h.opts = opts;
    return {
      close: () => { h.close(); opts.onClose('ended'); },
      acknowledgeTool: h.acknowledgeTool,
    };
  }),
}));

vi.mock('../lib/helperSessions.js', async (orig) => {
  const actual = await orig<typeof import('../lib/helperSessions.js')>();
  return {
    ...actual,
    appendTurn: vi.fn((...args: Parameters<typeof actual.appendTurn>) => {
      h.appendCalls.push(args[4]);
      if (args[4] === 'flag' && h.failFlag > 0) { h.failFlag--; return Promise.reject(new Error('boom')); }
      return actual.appendTurn(...args);
    }),
  };
});

const familyId = 'famHelp';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => {
  h.opts = null; h.connectError = null; h.gate = null; h.entered = false; h.appendCalls = []; h.failFlag = 0; h.close.mockClear(); h.acknowledgeTool.mockClear();
  await clearFirestoreData();
  await signOut(kidBundle().auth);
});
afterEach(() => { vi.useRealTimers(); });

async function seedKid(helperEnabled: boolean): Promise<string> {
  await signInTestParent('helpparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await setDoc(doc(parentFb.db, `families/${familyId}/activities/act1`), {
    titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: 'Léelo', descriptionEn: 'Read it',
    suggestedPrice: 5000, category: 'learn', repeatable: true, active: true,
    createdBy: uid, createdAt: serverTimestamp(),
  });
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    ...(helperEnabled ? { helperEnabled: true, helperConsent: { byUid: uid, at: 0, textVersion: 1 } } : {}),
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

async function openSheet() {
  render(<KidSessionProvider><HelperButton activityId="act1" /></KidSessionProvider>);
  await userEvent.click(await screen.findByRole('button', { name: /ayúdame/i }));
}

async function live() {
  await openSheet();
  await waitFor(() => expect(h.opts).not.toBeNull(), { timeout: 5000 });
}

function emit(e: unknown) { act(() => { h.opts!.onEvent(e); }); }
const kidSays = (transcript: string) =>
  ({ type: 'conversation.item.input_audio_transcription.completed', transcript });

async function turnDocs() {
  const sessions = await getDocs(collection(parentFb.db, `families/${familyId}/helperSessions`));
  const all = await Promise.all(
    sessions.docs.map((d) => getDocs(collection(parentFb.db, `${d.ref.path}/turns`))),
  );
  return all.flatMap((snap) => snap.docs);
}

describe('HelperButton and sheet', () => {
  it('Ayúdame is hidden when helperEnabled is false', async () => {
    await signInTestKid(await seedKid(false));
    render(<KidSessionProvider><HelperButton activityId="act1" /></KidSessionProvider>);
    await new Promise((r) => setTimeout(r, 800));
    expect(screen.queryByRole('button', { name: /ayúdame/i })).toBeNull();
  });

  it('Ayúdame shows when on and opens the sheet', async () => {
    await signInTestKid(await seedKid(true));
    await openSheet();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Terminar' })).toBeInTheDocument();
    // let the start settle so no callable outlives the test
    await waitFor(() => expect(h.opts).not.toBeNull(), { timeout: 5000 });
  });

  it('a kid transcript event shows the line and writes turn t000', async () => {
    await signInTestKid(await seedKid(true));
    await live();
    emit(kidSays('¿Cómo empiezo?'));
    expect(await screen.findByText('¿Cómo empiezo?')).toBeInTheDocument();
    await waitFor(async () => {
      const docs = await turnDocs();
      expect(docs.map((d) => d.id)).toEqual(['t000']);
      expect(docs[0]!.get('who')).toBe('kid');
      expect(docs[0]!.get('text')).toBe('¿Cómo empiezo?');
    }, { timeout: 5000 });
  });

  it('Terminar ends the session and shows the closing line', async () => {
    await signInTestKid(await seedKid(true));
    await live();
    await userEvent.click(screen.getByRole('button', { name: 'Terminar' }));
    expect(await screen.findByText('¡Muy bien! Cuando termines, toca ¡Lo hice!')).toBeInTheDocument();
    expect(h.close).toHaveBeenCalled();
  });

  it('60 s with no events ends the session', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await signInTestKid(await seedKid(true));
    await live();
    await act(async () => { await vi.advanceTimersByTimeAsync(59_000); });
    expect(screen.queryByText(/muy bien/i)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(screen.getByText('¡Muy bien! Cuando termines, toca ¡Lo hice!')).toBeInTheDocument();
    expect(h.close).toHaveBeenCalled();
  });

  it('300 s ends a live session even while talking', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await signInTestKid(await seedKid(true));
    await live();
    for (let i = 0; i < 29; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      emit({ type: 'input_audio_buffer.speech_started' });
    }
    expect(screen.queryByText(/muy bien/i)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    expect(screen.getByText('¡Muy bien! Cuando termines, toca ¡Lo hice!')).toBeInTheDocument();
  });

  it("the start after the daily limit shows 'Ya usaste el asistente hoy'", async () => {
    await signInTestKid(await seedKid(true));
    for (let i = 0; i < HELPER_DAILY_SESSIONS; i++) {
      await callables(kidBundle()).startHelperSession({ familyId, activityId: 'act1', lang: 'es' });
    }
    await openSheet();
    expect(await screen.findByText('Ya usaste el asistente hoy')).toBeInTheDocument();
    expect(h.opts).toBeNull();
  });

  it('mic denied shows the friendly message', async () => {
    await signInTestKid(await seedKid(true));
    h.connectError = new DOMException('no', 'NotAllowedError');
    await openSheet();
    expect(await screen.findByText(/micrófono/i)).toBeInTheDocument();
  });

  it('a connection error ends cleanly, keeping turns', async () => {
    await signInTestKid(await seedKid(true));
    await live();
    emit(kidSays('Hola cerdito'));
    act(() => { h.opts!.onClose('error'); });
    expect(await screen.findByText('¡Muy bien! Cuando termines, toca ¡Lo hice!')).toBeInTheDocument();
    expect(screen.getByText('Hola cerdito')).toBeInTheDocument();
  });

  it('a tell_an_adult event writes a flag turn and acknowledges the tool', async () => {
    await signInTestKid(await seedKid(true));
    await live();
    emit({
      type: 'response.function_call_arguments.done', name: 'tell_an_adult',
      call_id: 'call_1', arguments: JSON.stringify({ reason: 'me siento mal' }),
    });
    expect(h.acknowledgeTool).toHaveBeenCalledWith('call_1');
    await waitFor(async () => {
      const docs = await turnDocs();
      expect(docs.map((d) => d.get('who'))).toEqual(['flag']);
    }, { timeout: 5000 });
  });

  it('closes the connection if the sheet unmounts while connecting', async () => {
    await signInTestKid(await seedKid(true));
    let release!: () => void;
    h.gate = new Promise<void>((r) => { release = r; });
    const { unmount } = render(<KidSessionProvider><HelperButton activityId="act1" /></KidSessionProvider>);
    await userEvent.click(await screen.findByRole('button', { name: /ayúdame/i }));
    await waitFor(() => expect(h.entered).toBe(true), { timeout: 5000 });
    unmount();
    expect(h.close).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(h.close).toHaveBeenCalled(), { timeout: 5000 });
  });
});

describe('start only from a tap', () => {
  it('under StrictMode one open creates exactly one session', async () => {
    await signInTestKid(await seedKid(true));
    render(<StrictMode><KidSessionProvider><HelperButton activityId="act1" /></KidSessionProvider></StrictMode>);
    await userEvent.click(await screen.findByRole('button', { name: /ayúdame/i }));
    await waitFor(() => expect(h.opts).not.toBeNull(), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 500));
    const sessions = await getDocs(collection(parentFb.db, `families/${familyId}/helperSessions`));
    expect(sessions.size).toBe(1);
  });

  it('an ended session does not restart by itself', async () => {
    await signInTestKid(await seedKid(true));
    await live();
    await userEvent.click(screen.getByRole('button', { name: 'Terminar' }));
    await screen.findByText('¡Muy bien! Cuando termines, toca ¡Lo hice!');
    await new Promise((r) => setTimeout(r, 500));
    const sessions = await getDocs(collection(parentFb.db, `families/${familyId}/helperSessions`));
    expect(sessions.size).toBe(1);
  });
});

describe('turn writes', () => {
  const flagEvent = {
    type: 'response.function_call_arguments.done', name: 'tell_an_adult',
    call_id: 'call_9', arguments: JSON.stringify({ reason: 'me siento mal' }),
  };

  it('retries a failed flag turn once and warns without the text', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await signInTestKid(await seedKid(true));
    h.failFlag = 1;
    await live();
    emit(flagEvent);
    await waitFor(() => expect(h.appendCalls.filter((w) => w === 'flag')).toHaveLength(2), { timeout: 5000 });
    await waitFor(async () => expect((await turnDocs()).map((d) => d.get('who'))).toEqual(['flag']), { timeout: 5000 });
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('me siento mal');
    warn.mockRestore();
  });

  it('acknowledges a tool call that arrives before the connection resolves', async () => {
    await signInTestKid(await seedKid(true));
    let release!: () => void;
    h.gate = new Promise<void>((r) => { release = r; });
    await openSheet();
    await waitFor(() => expect(h.entered).toBe(true), { timeout: 5000 });
    emit(flagEvent);
    expect(h.acknowledgeTool).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(h.acknowledgeTool).toHaveBeenCalledWith('call_9'), { timeout: 5000 });
  });
});
