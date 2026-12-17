/**
 * A stand-in for the browser's speechSynthesis. Nothing installs it by
 * default, so tests that don't ask for it see no speech API at all and the
 * app keeps its one-tap behaviour.
 */
export interface FakeVoice { lang: string; name: string }
export interface Spoken { text: string; lang: string; rate: number }

export interface FakeSpeech {
  spoken: Spoken[];
  cancelCount: number;
  resumeCount: number;
  /** true: speak() is accepted but nothing sounds, as before the first tap on some phones */
  blocked: boolean;
  setVoices(v: FakeVoice[]): void;
  /** Fire the last utterance's error event, as a failing engine would. */
  fail(error: string): void;
}

let installed: { prevSynth: unknown; prevUtter: unknown } | null = null;

export function installFakeSpeech(opts?: { voices?: FakeVoice[]; blocked?: boolean }): FakeSpeech {
  uninstallFakeSpeech();
  let voices: FakeVoice[] = opts?.voices ?? [{ lang: 'es-CO', name: 'es' }, { lang: 'en-US', name: 'en' }];
  const target = new EventTarget();
  const fake: FakeSpeech = {
    spoken: [],
    cancelCount: 0,
    resumeCount: 0,
    blocked: opts?.blocked ?? false,
    setVoices(v) { voices = v; target.dispatchEvent(new Event('voiceschanged')); },
    fail(error) { last?.onerror?.({ error }); },
  };
  let last: { onerror?: ((e: { error: string }) => void) | null } | null = null;
  const synth = {
    getVoices: () => voices,
    speak: (u: { text: string; lang: string; rate: number; onstart?: (() => void) | null; onerror?: ((e: { error: string }) => void) | null }) => {
      last = u;
      if (fake.blocked) return;
      u.onstart?.();
      fake.spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
    },
    resume: () => { fake.resumeCount++; },
    cancel: () => { fake.cancelCount++; },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
  class Utterance {
    text: string; lang = ''; rate = 1; voice: unknown = null; onerror: ((e: { error: string }) => void) | null = null;
    constructor(text: string) { this.text = text; }
  }
  const w = window as unknown as Record<string, unknown>;
  installed = { prevSynth: w.speechSynthesis, prevUtter: w.SpeechSynthesisUtterance };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true, writable: true });
  return fake;
}

export function uninstallFakeSpeech(): void {
  if (!installed) return;
  const w = window as unknown as Record<string, unknown>;
  if (installed.prevSynth === undefined) delete w.speechSynthesis;
  else w.speechSynthesis = installed.prevSynth;
  if (installed.prevUtter === undefined) delete w.SpeechSynthesisUtterance;
  else w.SpeechSynthesisUtterance = installed.prevUtter;
  installed = null;
}
