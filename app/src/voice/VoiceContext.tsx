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
  /** Say the line the current screen registered through useNarration. */
  replayCurrent(): void;
  /**
   * Read any text with the phone's own voice (for words no clip covers).
   * onStart runs once it really sounds: some phones stay silent until a tap.
   */
  speak(text: string, onStart?: () => void): void;
  /** False when muted, or the phone has no speech or no voice for the app language. */
  canSpeak: boolean;
  /** Stop the phone's voice mid-sentence (the pig's clips are not touched). */
  stopSpeaking(): void;
  /**
   * While true the pig's clips stay silent (the live helper owns the speaker).
   * Turning it on also cuts whatever is playing. The phone voice via speak()
   * is not gated: the helper's closing line uses it.
   */
  setHelperLive(live: boolean): void;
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

interface SynthLike {
  getVoices(): { lang: string }[];
  speak(u: unknown): void;
  cancel(): void;
  resume?(): void;
  addEventListener?(type: string, fn: () => void): void;
  removeEventListener?(type: string, fn: () => void): void;
}

function synth(): SynthLike | null {
  try {
    const s = (globalThis as { speechSynthesis?: SynthLike }).speechSynthesis;
    return s && typeof s.speak === 'function' ? s : null;
  } catch { return null; }
}

/** The voice to speak `lang` with: the phone's own region first, else any. */
function bestVoice<V extends { lang: string }>(voices: V[], lang: VoiceLang): V | undefined {
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  let preferred = '';
  try { preferred = navigator.language.toLowerCase(); } catch { /* none */ }
  return matching.find((v) => v.lang.toLowerCase().replace('_', '-') === preferred) ?? matching[0];
}

/** Errors that mean this phone cannot speak; 'interrupted'/'canceled' are just us stopping it. */
const FATAL_SPEECH_ERRORS = new Set([
  'synthesis-failed', 'synthesis-unavailable', 'audio-hardware', 'network', 'language-unavailable', 'voice-unavailable',
]);

function cancelSpeech(): void {
  try { synth()?.cancel(); } catch { /* ignore */ }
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
  let active = 0; // play() calls still running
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
      active++;
      try {
        const a = audio();
        for (const url of urls) {
          if (mine !== token) return;
          await playOne(a, url);
        }
      } catch { /* silent by design */ } finally { active--; }
    },
    stop() {
      interrupt();
      try { el?.pause(); } catch { /* ignore */ }
    },
    unlock() {
      if (active > 0) return; // never disturb a clip that is already speaking
      try {
        const a = audio();
        a.src = SILENT_WAV;
        const p = a.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch { /* ignore */ }
    },
  };
}

const SILENT: Voice & { setCurrentLine(clip: string): () => void } = {
  say: async () => {}, muted: false, setMuted: () => {}, unlock: () => {},
  replayCurrent: () => {}, setCurrentLine: () => () => {}, speak: () => {}, canSpeak: false,
  stopSpeaking: () => {}, setHelperLive: () => {},
};

type VoiceInternal = Voice & { setCurrentLine(clip: string): () => void };
const VoiceContext = createContext<VoiceInternal>(SILENT);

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

  // the phone's voices; Chrome fills the list only after 'voiceschanged'
  const [voices, setVoices] = useState<{ lang: string }[]>(() => {
    try { return synth()?.getVoices() ?? []; } catch { return []; }
  });
  useEffect(() => {
    const s = synth();
    if (!s?.addEventListener) return;
    const update = () => { try { setVoices(s.getVoices()); } catch { /* ignore */ } };
    update();
    s.addEventListener('voiceschanged', update);
    return () => s.removeEventListener?.('voiceschanged', update);
  }, []);
  const voice = bestVoice(voices, lang);
  // a voice that is listed but fails (offline data missing, no audio device)
  // would cost every tap a second one for nothing: stop offering it
  const [broken, setBroken] = useState(false);
  const canSpeak = !muted && !broken && voice !== undefined;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;


  const speak = useCallback((text: string, onStart?: () => void) => {
    try {
      const s = synth();
      const v = voiceRef.current;
      if (!s || !v || mutedRef.current || text.trim() === '') return;
      s.cancel();
      (playerRef.current ?? defaultPlayer.current)?.stop();
      const Utterance = (globalThis as { SpeechSynthesisUtterance?: new (t: string) => {
        lang: string; rate: number; voice: unknown;
      } }).SpeechSynthesisUtterance;
      if (!Utterance) return;
      const u = new Utterance(text) as InstanceType<typeof Utterance> & {
        onerror: ((e: { error?: string }) => void) | null;
        onstart: (() => void) | null;
      };
      u.lang = v.lang;
      u.voice = v;
      u.rate = 0.9;
      if (onStart) u.onstart = onStart;
      u.onerror = (e) => { if (e.error && FATAL_SPEECH_ERRORS.has(e.error)) setBroken(true); };
      s.resume?.(); // Chrome can leave the engine paused after the tab was hidden
      s.speak(u);
    } catch { /* voice is an extra; a screen must work silently */ }
  }, []);

  const helperLiveRef = useRef(false);
  const say = useCallback(async (clips: string | string[], opts?: { fallback?: string }): Promise<void> => {
    try {
      if (helperLiveRef.current) return; // the live helper owns the speaker
      cancelSpeech(); // only one voice talks: the pig takes over from the phone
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
      cancelSpeech();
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

  const currentLine = useRef<string | null>(null);
  const sayRef = useRef(say);
  sayRef.current = say;
  const replayCurrent = useCallback(() => {
    if (currentLine.current) void sayRef.current(currentLine.current);
  }, []);
  // returns the cleanup: clears the line only if it is still this clip
  const setCurrentLine = useCallback((clip: string) => {
    currentLine.current = clip;
    return () => { if (currentLine.current === clip) currentLine.current = null; };
  }, []);

  const stopSpeaking = useCallback(() => { cancelSpeech(); }, []);
  const setHelperLive = useCallback((live: boolean) => {
    helperLiveRef.current = live;
    if (live) {
      try { (playerRef.current ?? defaultPlayer.current)?.stop(); } catch { /* ignore */ }
      cancelSpeech();
    }
  }, []);

  const value = useMemo<VoiceInternal>(
    () => ({ say, muted, setMuted, unlock, replayCurrent, setCurrentLine, speak, canSpeak, stopSpeaking, setHelperLive }),
    [say, muted, setMuted, unlock, replayCurrent, setCurrentLine, speak, canSpeak, stopSpeaking, setHelperLive]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): Voice {
  return useContext(VoiceContext);
}

/** Replay function for a screen's line; with auto, says it once per mount. */
export function useNarration(clip: string, opts?: { auto: boolean }): () => void {
  const { say, setCurrentLine } = useContext(VoiceContext);
  const sayRef = useRef(say);
  sayRef.current = say;
  // whatever `auto` is, this is now the screen's line (the pig replays it)
  useEffect(() => setCurrentLine(clip), [clip, setCurrentLine]);
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const auto = opts?.auto ?? false;
  // each distinct clip is spoken once, so a screen that moves to its next
  // step says the new line but a re-render never repeats the same one
  const lastSpoken = useRef<string | null>(null);
  useEffect(() => {
    if (!auto || lastSpoken.current === clip) return;
    lastSpoken.current = clip;
    void sayRef.current(clip);
  }, [auto, clip]);
  return useCallback(() => { void sayRef.current(clipRef.current); }, []);
}
