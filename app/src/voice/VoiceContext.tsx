import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { VoiceLang } from './amountClips.js';

export interface VoicePlayer {
  play(urls: string[]): Promise<void>;
  stop(): void;
}

export interface Voice {
  /**
   * Default: ids missing from the manifest are skipped. Amount sentences MUST
   * pass `fallback: 'cheer_generic'`: then ANY missing id plays only the
   * fallback (or nothing if that is missing too), never a partial number.
   */
  say(clips: string | string[], opts?: { fallback?: string }): Promise<void>;
  muted: boolean;
  setMuted(m: boolean): void;
  unlock(): void;
}

const MUTE_KEY = 'mk.voice.muted';
// 0.1 s of silence; played from a user gesture so iOS allows later playback
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}
function writeMuted(m: boolean): void {
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* private mode: not persisted */ }
}

function toLang(language: string | undefined): VoiceLang {
  return language?.toLowerCase().startsWith('en') ? 'en' : 'es';
}

/**
 * One reused <audio> element, URLs played back to back. Never throws out of
 * play(). stop() and a newer play() both resolve whatever is in flight, so no
 * say() is left pending and no listener leaks. Exported for tests (fake Audio).
 */
export function createDefaultPlayer(
  makeAudio: () => HTMLAudioElement = () => new Audio(),
): VoicePlayer & { unlock(): void } {
  let el: HTMLAudioElement | null = null;
  let token = 0;
  let cancelCurrent: (() => void) | null = null;
  const audio = () => (el ??= makeAudio());

  function playOne(a: HTMLAudioElement, url: string): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = () => {
        a.removeEventListener('ended', done);
        a.removeEventListener('error', done);
        if (cancelCurrent === done) cancelCurrent = null;
        resolve();
      };
      cancelCurrent = done;
      a.addEventListener('ended', done);
      a.addEventListener('error', done);
      a.src = url;
      try {
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(done);
      } catch { done(); }
    });
  }

  function interrupt() {
    token++;
    const cancel = cancelCurrent;
    cancelCurrent = null;
    cancel?.();
  }

  return {
    async play(urls) {
      interrupt(); // resolves any older play() still waiting
      const mine = token;
      try {
        const a = audio();
        for (const url of urls) {
          if (mine !== token) return;
          await playOne(a, url);
        }
      } catch { /* silent by design */ }
    },
    stop() {
      interrupt();
      try { el?.pause(); } catch { /* ignore */ }
    },
    unlock() {
      try {
        const a = audio();
        a.src = SILENT_WAV;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    },
  };
}

const SILENT: Voice = {
  say: async () => {}, muted: false, setMuted: () => {}, unlock: () => {},
};

const VoiceContext = createContext<Voice>(SILENT);

export function VoiceProvider(
  { children, player, manifestUrl = '/voice/manifest.json' }:
  { children: ReactNode; player?: VoicePlayer; manifestUrl?: string },
) {
  const { i18n } = useTranslation();
  const lang = toLang(i18n.language);
  const [muted, setMutedState] = useState(readMuted);

  const defaultPlayer = useRef<(VoicePlayer & { unlock(): void }) | null>(null);

  const manifest = useRef<Promise<Record<string, string>> | null>(null);
  const loadManifest = useCallback((): Promise<Record<string, string>> => {
    if (!manifest.current) {
      manifest.current = (async () => {
        const res = await fetch(manifestUrl);
        if (!res.ok) throw new Error(`manifest ${res.status}`);
        const data: unknown = await res.json();
        return data && typeof data === 'object' ? (data as Record<string, string>) : {};
      })();
      // a failed load is retried on the next say, not cached forever
      manifest.current.catch(() => { manifest.current = null; });
    }
    return manifest.current;
  }, [manifestUrl]);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const playerRef = useRef(player);
  playerRef.current = player;

  const say = useCallback(async (clips: string | string[], opts?: { fallback?: string }): Promise<void> => {
    try {
      if (mutedRef.current) return;
      const ids = Array.isArray(clips) ? clips : [clips];
      const map = await loadManifest();
      if (mutedRef.current) return;
      const lookup = (id: string) => {
        const v = map[`${lang}/${id}`];
        return typeof v === 'string' && v.length > 0 ? `/${v.replace(/^\/+/, '')}` : null;
      };
      let urls: string[];
      const all = ids.map(lookup);
      if (opts?.fallback !== undefined && all.some((u) => u === null)) {
        const fb = lookup(opts.fallback);
        urls = fb ? [fb] : [];
      } else {
        urls = all.filter((u): u is string => u !== null);
      }
      if (urls.length === 0) return;
      await (playerRef.current ?? (defaultPlayer.current ??= createDefaultPlayer())).play(urls);
    } catch { /* voice is an extra; a screen must work silently */ }
  }, [lang, loadManifest]);

  const setMuted = useCallback((m: boolean) => {
    setMutedState(m);
    mutedRef.current = m;
    writeMuted(m);
    if (m) {
      try { (playerRef.current ?? defaultPlayer.current)?.stop(); } catch { /* ignore */ }
    }
  }, []);

  const unlock = useCallback(() => {
    if (playerRef.current) return; // injected players manage their own gesture rules
    try { (defaultPlayer.current ??= createDefaultPlayer()).unlock(); } catch { /* ignore */ }
  }, []);

  // stop speaking when the provider goes away
  useEffect(() => () => {
    try { (playerRef.current ?? defaultPlayer.current)?.stop(); } catch { /* ignore */ }
  }, []);

  const value = useMemo<Voice>(
    () => ({ say, muted, setMuted, unlock }), [say, muted, setMuted, unlock]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): Voice {
  return useContext(VoiceContext);
}

/** Replay function for a screen's line; with auto, says it once per mount. */
export function useNarration(clip: string, opts?: { auto: boolean }): () => void {
  const { say } = useVoice();
  const sayRef = useRef(say);
  sayRef.current = say;
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const auto = opts?.auto ?? false;
  const done = useRef(false);
  useEffect(() => {
    if (!auto || done.current) return;
    done.current = true;
    void sayRef.current(clipRef.current);
  }, [auto]);
  return useCallback(() => { void sayRef.current(clipRef.current); }, []);
}
