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
  setVoices(v: FakeVoice[]): void;
}

let installed: { prevSynth: unknown; prevUtter: unknown } | null = null;

export function installFakeSpeech(opts?: { voices?: FakeVoice[] }): FakeSpeech {
  uninstallFakeSpeech();
  let voices: FakeVoice[] = opts?.voices ?? [{ lang: 'es-CO', name: 'es' }, { lang: 'en-US', name: 'en' }];
  const target = new EventTarget();
  const fake: FakeSpeech = {
    spoken: [],
    cancelCount: 0,
    setVoices(v) { voices = v; target.dispatchEvent(new Event('voiceschanged')); },
  };
  const synth = {
    getVoices: () => voices,
    speak: (u: { text: string; lang: string; rate: number }) => {
      fake.spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
    },
    cancel: () => { fake.cancelCount++; },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
  class Utterance {
    text: string; lang = ''; rate = 1; voice: unknown = null;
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
