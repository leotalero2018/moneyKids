import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, waitFor } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { initI18n } from '../i18n/index.js';
import { VoiceProvider, useVoice, useNarration, createDefaultPlayer, type VoicePlayer } from './VoiceContext.js';
import { installFakeSpeech, uninstallFakeSpeech } from '../test/fakeSpeech.js';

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

  it('says each new clip once as the clip changes', async () => {
    const { player, play } = fakePlayer();
    function Steps({ clip }: { clip: string }) { useNarration(clip, { auto: true }); return null; }
    const ui = (clip: string) => <VoiceProvider player={player}><Steps clip={clip} /></VoiceProvider>;
    const { rerender } = render(ui('new_photo'));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    rerender(ui('home_welcome'));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    expect(play).toHaveBeenLastCalledWith(['/voice/es/home_welcome.mp3']);
    rerender(ui('home_welcome'));
    await new Promise((r) => setTimeout(r, 20));
    expect(play).toHaveBeenCalledTimes(2);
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

describe('replayCurrent', () => {
  function Screen({ clip }: { clip: string }) { useNarration(clip); return null; }
  function Pigtap() {
    const { replayCurrent } = useVoice();
    return <button onClick={replayCurrent}>pig</button>;
  }
  const setup = (child: ReactNode) => {
    const { player, play } = fakePlayer();
    const utils = render(<VoiceProvider player={player}><Pigtap />{child}</VoiceProvider>);
    return { play, ...utils, player };
  };
  const tap = async (r: ReturnType<typeof setup>) => {
    await act(async () => { r.getByText('pig').click(); });
  };

  it('replays the clip the screen registered, without auto', async () => {
    const r = setup(<Screen clip="home_welcome" />);
    await tap(r);
    expect(r.play).toHaveBeenCalledWith(['/voice/es/home_welcome.mp3']);
  });
  it('follows the clip when the screen changes it', async () => {
    const r = setup(<Screen clip="home_welcome" />);
    r.rerender(<VoiceProvider player={r.player}><Pigtap /><Screen clip="new_photo" /></VoiceProvider>);
    await tap(r);
    expect(r.play).toHaveBeenLastCalledWith(['/voice/es/new_photo.mp3']);
  });
  it('is cleared on unmount', async () => {
    const r = setup(<Screen clip="home_welcome" />);
    r.rerender(<VoiceProvider player={r.player}><Pigtap /></VoiceProvider>);
    await tap(r);
    expect(r.play).not.toHaveBeenCalled();
  });
});

describe('say with fallback (atomic)', () => {
  it('plays only the fallback when any fragment is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, json: async () => ({ ...MANIFEST, 'es/cheer_generic': 'voice/es/cheer_generic.mp3' }),
    })));
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say(['n7', 'n21', 'thousand'], { fallback: 'cheer_generic' }); });
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith(['/voice/es/cheer_generic.mp3']);
  });
  it('plays the whole list when nothing is missing', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => { await result.current.say(['n7', 'thousand'], { fallback: 'cheer_generic' }); });
    expect(play).toHaveBeenCalledWith(['/voice/es/n7.mp3', '/voice/es/thousand.mp3']);
  });
  it('plays nothing and resolves when the fallback is missing too', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    await act(async () => {
      await expect(result.current.say(['n7', 'n21'], { fallback: 'cheer_generic' })).resolves.toBeUndefined();
    });
    expect(play).not.toHaveBeenCalled();
  });
});

describe('default player', () => {
  function fakeAudio() {
    const listeners = new Map<string, Set<() => void>>();
    const el = {
      src: '',
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      addEventListener: (e: string, f: () => void) => {
        if (!listeners.has(e)) listeners.set(e, new Set());
        listeners.get(e)!.add(f);
      },
      removeEventListener: (e: string, f: () => void) => { listeners.get(e)?.delete(f); },
    };
    const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
    const fire = (e: string) => [...(listeners.get(e) ?? [])].forEach((f) => f());
    return { el: el as unknown as HTMLAudioElement, raw: el, count, fire };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('plays urls in sequence as each one ends', async () => {
    const a = fakeAudio();
    const p = createDefaultPlayer(() => a.el);
    const done = p.play(['/a.mp3', '/b.mp3']);
    await tick();
    expect(a.raw.src).toBe('/a.mp3');
    a.fire('ended');
    await tick();
    expect(a.raw.src).toBe('/b.mp3');
    a.fire('ended');
    await done;
    expect(a.count()).toBe(0);
  });
  it('stop() resolves the pending play and leaks no listeners', async () => {
    const a = fakeAudio();
    const p = createDefaultPlayer(() => a.el);
    const done = p.play(['/a.mp3', '/b.mp3']);
    await tick();
    p.stop();
    await expect(done).resolves.toBeUndefined();
    expect(a.raw.pause).toHaveBeenCalled();
    expect(a.count()).toBe(0);
    expect(a.raw.src).toBe('/a.mp3'); // the second url never started
  });
  it('a new play() resolves the older one', async () => {
    const a = fakeAudio();
    const p = createDefaultPlayer(() => a.el);
    const first = p.play(['/a.mp3']);
    await tick();
    const second = p.play(['/b.mp3']);
    await expect(first).resolves.toBeUndefined();
    await tick();
    expect(a.raw.src).toBe('/b.mp3');
    a.fire('ended');
    await second;
    expect(a.count()).toBe(0);
  });
  it('unlock() does not disturb a clip that is playing', async () => {
    const a = fakeAudio();
    const p = createDefaultPlayer(() => a.el);
    const done = p.play(['/a.mp3']);
    await tick();
    p.unlock();
    expect(a.raw.src).toBe('/a.mp3');
    a.fire('ended');
    await done;
    p.unlock();
    expect(a.raw.src).toContain('data:audio/wav');
  });
  it('a rejecting audio.play() still resolves', async () => {
    const a = fakeAudio();
    a.raw.play.mockRejectedValue(new DOMException('blocked', 'NotAllowedError'));
    const p = createDefaultPlayer(() => a.el);
    await expect(p.play(['/a.mp3'])).resolves.toBeUndefined();
  });
});

describe('speak (the phone voice)', () => {
  afterEach(() => { uninstallFakeSpeech(); });

  it('speak uses the app language', () => {
    const fake = installFakeSpeech({ voices: [{ lang: 'es-CO', name: 'a' }, { lang: 'en-US', name: 'b' }] });
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(result.current.canSpeak).toBe(true);
    act(() => result.current.speak('Lee un libro'));
    expect(fake.spoken[0]).toEqual({ text: 'Lee un libro', lang: 'es-CO', rate: 0.9 });
  });

  it('canSpeak is false without the API', () => {
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(result.current.canSpeak).toBe(false);
    expect(() => result.current.speak('x')).not.toThrow();
  });

  it('canSpeak is false with no voice for the language', () => {
    installFakeSpeech({ voices: [{ lang: 'en-US', name: 'b' }] });
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(result.current.canSpeak).toBe(false);
  });

  it('voices arriving later enable speech', () => {
    const fake = installFakeSpeech({ voices: [] });
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    expect(result.current.canSpeak).toBe(false);
    act(() => fake.setVoices([{ lang: 'es-ES', name: 'a' }]));
    expect(result.current.canSpeak).toBe(true);
  });

  it('muted silences speech', () => {
    const fake = installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.setMuted(true));
    expect(result.current.canSpeak).toBe(false);
    act(() => result.current.speak('x'));
    expect(fake.spoken).toEqual([]);
  });

  it('speak stops the clip player', () => {
    installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.speak('x'));
    expect(player.stop).toHaveBeenCalledTimes(1);
  });

  it('say cancels speech', async () => {
    const fake = installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    const before = fake.cancelCount;
    await act(async () => { await result.current.say('home_welcome'); });
    expect(fake.cancelCount).toBe(before + 1);
  });

  it('a failed utterance turns speech off', () => {
    const fake = installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.speak('x'));
    act(() => fake.fail('synthesis-failed'));
    expect(result.current.canSpeak).toBe(false);
  });

  it('an interrupted utterance keeps speech on', () => {
    const fake = installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.speak('x'));
    act(() => fake.fail('interrupted'));
    expect(result.current.canSpeak).toBe(true);
  });

  it('speak resumes a paused engine', () => {
    const fake = installFakeSpeech();
    const { player } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.speak('x'));
    expect(fake.resumeCount).toBe(1);
  });
});

describe('setHelperLive', () => {
  it('keeps the pig quiet while the helper is live, and stops what is playing', async () => {
    const { player, play } = fakePlayer();
    const { result } = renderHook(() => useVoice(), { wrapper: wrapperFor(player) });
    act(() => result.current.setHelperLive(true));
    expect(player.stop).toHaveBeenCalled();
    await act(async () => { await result.current.say('home_welcome'); });
    expect(play).not.toHaveBeenCalled();
    act(() => result.current.setHelperLive(false));
    await act(async () => { await result.current.say('home_welcome'); });
    expect(play).toHaveBeenCalledTimes(1);
  });
});
