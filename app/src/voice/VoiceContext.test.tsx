import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, waitFor } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { initI18n } from '../i18n/index.js';
import { VoiceProvider, useVoice, useNarration, type VoicePlayer } from './VoiceContext.js';

const MANIFEST = {
  'es/home_welcome': 'voice/es/home_welcome.mp3',
  'es/n7': 'voice/es/n7.mp3',
  'es/thousand': 'voice/es/thousand.mp3',
  'es/new_photo': 'voice/es/new_photo.mp3',
  'en/new_photo': 'voice/en/new_photo.mp3',
};

function fakePlayer(impl?: () => Promise<void>) {
  const play = vi.fn<(urls: string[]) => Promise<void>>(impl ?? (async () => {}));
  const player: VoicePlayer = { play, stop: vi.fn() };
  return { player, play };
}

function stubManifest() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => MANIFEST })));
}

function wrapperFor(player: VoicePlayer) {
  return ({ children }: { children: ReactNode }) => (
    <VoiceProvider player={player}>{children}</VoiceProvider>
  );
}

// Node 25+ ships a global `localStorage` that shadows jsdom's and is unusable
// without a flag, so the suite brings its own in-memory one
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => { data.set(k, v); }),
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
  };
}
let storage: ReturnType<typeof memoryStorage>;

beforeEach(async () => {
  await initI18n('es');
  storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  stubManifest();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('VoiceProvider', () => {
  it('plays a clip from the manifest at /<value>', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say('home_welcome'); });
    expect(play).toHaveBeenCalledWith(['/voice/es/home_welcome.mp3']);
  });

  it('skips ids missing from the manifest and still resolves', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say(['n7', 'nope', 'thousand']); });
    expect(play).toHaveBeenCalledWith(['/voice/es/n7.mp3', '/voice/es/thousand.mp3']);
  });

  it('is silent when muted and persists the choice across a remount', async () => {
    const { player, play } = fakePlayer();
    const first = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => first.result.current.setMuted(true));
    expect(storage.getItem('mk.voice.muted')).toBe('1');
    await act(async () => { await first.result.current.say('home_welcome'); });
    expect(play).not.toHaveBeenCalled();
    first.unmount();
    const second = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(second.result.current.muted).toBe(true);
    await act(async () => { await second.result.current.say('home_welcome'); });
    expect(play).not.toHaveBeenCalled();
  });

  it('survives a throwing localStorage', async () => {
    storage.getItem.mockImplementation(() => { throw new Error('denied'); });
    storage.setItem.mockImplementation(() => { throw new Error('denied'); });
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(result.current.muted).toBe(false);
    act(() => result.current.setMuted(true));
    expect(result.current.muted).toBe(true);
    await act(async () => { await result.current.say('home_welcome'); });
    expect(play).not.toHaveBeenCalled();
  });

  it('resolves when the player rejects (autoplay blocked)', async () => {
    const { player } = fakePlayer(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')));
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await expect(result.current.say('home_welcome')).resolves.toBeUndefined(); });
  });

  it('resolves silently when the manifest cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await expect(result.current.say('home_welcome')).resolves.toBeUndefined(); });
    expect(play).not.toHaveBeenCalled();
  });

  it('resolves silently when the manifest is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say('home_welcome'); });
    expect(play).not.toHaveBeenCalled();
  });

  it('uses the current i18n language', async () => {
    await initI18n('en');
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say('new_photo'); });
    expect(play).toHaveBeenCalledWith(['/voice/en/new_photo.mp3']);
  });
});

describe('useNarration', () => {
  function Probe({ auto }: { auto: boolean }) {
    const [, setN] = useState(0);
    useNarration('new_photo', { auto });
    useEffect(() => { setN(1); }, []);
    return null;
  }

  it('says the clip once on mount, not on re-render', async () => {
    const { player, play } = fakePlayer();
    const { rerender } = render(<VoiceProvider player={player}><Probe auto /></VoiceProvider>);
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    rerender(<VoiceProvider player={player}><Probe auto /></VoiceProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(['/voice/es/new_photo.mp3']);
  });

  it('stays quiet without auto but returns a replay function', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useNarration('new_photo'), { wrapper: wrapperFor(player) });
    await new Promise((r) => setTimeout(r, 20));
    expect(play).not.toHaveBeenCalled();
    await act(async () => { result.current(); await new Promise((r) => setTimeout(r, 10)); });
    expect(play).toHaveBeenCalledTimes(1);
  });
});
