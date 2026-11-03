// @vitest-environment node
import { describe, it, expect } from 'vitest';

// the script is plain ESM outside src; a variable specifier keeps tsc from needing types for it
const scriptUrl = new URL('../../../scripts/generate-voice.mjs', import.meta.url).href;
const gen = (await import(/* @vite-ignore */ scriptUrl)) as {
  buildRequest(t: string, v: string, k: string): { url: string; init: { method: string; headers: Record<string, string>; body: string } };
  clipHash(t: string, v: string): string;
  placeholderWav(id: string): Buffer;
};

describe('generate-voice helpers', () => {
  it('builds the ElevenLabs request', () => {
    const { url, init } = gen.buildRequest('Hola', 'VOICE1', 'KEY');
    expect(url).toBe('https://api.elevenlabs.io/v1/text-to-speech/VOICE1');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'xi-api-key': 'KEY', 'Content-Type': 'application/json', Accept: 'audio/mpeg' });
    expect(JSON.parse(init.body)).toEqual({ text: 'Hola', model_id: 'eleven_multilingual_v2' });
  });

  it('hashes text and voice so either change invalidates a clip', () => {
    expect(gen.clipHash('a', 'v')).toBe(gen.clipHash('a', 'v'));
    expect(gen.clipHash('a', 'v')).not.toBe(gen.clipHash('a', 'w'));
    expect(gen.clipHash('a', 'v')).not.toBe(gen.clipHash('b', 'v'));
  });

  it('makes small, distinguishable placeholder WAVs', () => {
    const a = gen.placeholderWav('home_welcome');
    expect(a.toString('ascii', 0, 4)).toBe('RIFF');
    expect(a.length).toBeLessThan(6000);
    expect(a.equals(gen.placeholderWav('home_welcome'))).toBe(true);
    expect(a.equals(gen.placeholderWav('sent'))).toBe(false);
  });
});
