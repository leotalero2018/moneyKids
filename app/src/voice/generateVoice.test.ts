// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// the script is plain ESM outside src; a variable specifier keeps tsc from needing types for it
const scriptUrl = new URL('../../../scripts/generate-voice.mjs', import.meta.url).href;
const gen = (await import(/* @vite-ignore */ scriptUrl)) as {
  buildRequest(t: string, v: string, k: string): { url: string; init: { method: string; headers: Record<string, string>; body: string } };
  clipHash(t: string, v: string): string;
  placeholderWav(id: string): Buffer;
  validateLines(l: unknown): string | null;
  generate(o: Record<string, unknown>): Promise<{ failed: boolean; written: number; skipped: number; kept: string[] }>;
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

describe('generate loop', () => {
  const lines = { a: { es: 'uno', en: 'one' }, b: { es: 'dos', en: 'two' } };
  const quiet = { log: () => {}, error: () => {}, warn: () => {} };
  let dir: string;
  const ok = () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer, text: async () => '' });
  const run = (fetchFn: unknown, extra: Record<string, unknown> = {}) =>
    gen.generate({ lines, publicDir: dir, placeholder: false, apiKey: 'k', voiceId: 'v', fetchFn, log: quiet, ...extra });
  const json = (p: string) => JSON.parse(readFileSync(join(dir, 'voice', p), 'utf8')) as Record<string, string>;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'voice-')); });

  for (const [name, bad] of [
    ['a thrown fetch', () => { throw new Error('ENOTFOUND'); }],
    ['a non-2xx response', () => ({ ok: false, status: 500, text: async () => 'boom' })],
  ] as const) {
    it(`${name} mid-run leaves manifest and hashes consistent`, async () => {
      let n = 0;
      const r = await run(async () => (++n <= 2 ? ok() : bad()));
      expect(r.failed).toBe(true);
      const m = json('manifest.json');
      expect(Object.keys(m).sort()).toEqual(['en/a', 'es/a']);
      for (const v of Object.values(m)) expect(existsSync(join(dir, v))).toBe(true);
      expect(Object.keys(json('.hashes.json')).sort()).toEqual(['en/a', 'es/a']);
    });
  }

  it('skips a clip whose hash matches and file exists', async () => {
    await run(async () => ok());
    let calls = 0;
    const r = await run(async () => { calls++; return ok(); });
    expect(calls).toBe(0);
    expect(r.skipped).toBe(4);
  });

  it('placeholder mode keeps real mp3s unless named with only', async () => {
    await run(async () => ok());
    const p = { placeholder: true, voiceId: 'placeholder' };
    const r = await run(async () => ok(), p);
    expect(r.kept).toHaveLength(4);
    expect(json('manifest.json')['es/a']).toBe('voice/es/a.mp3');
    await run(async () => ok(), { ...p, only: ['a'] });
    expect(json('manifest.json')['es/a']).toBe('voice/es/a.wav');
    expect(existsSync(join(dir, 'voice/es/a.mp3'))).toBe(false);
    expect(json('manifest.json')['es/b']).toBe('voice/es/b.mp3');
  });

  it('rejects lines missing a language', () => {
    expect(gen.validateLines(lines)).toBeNull();
    expect(gen.validateLines({ x: { es: 'hola', en: '' } })).toContain('x');
  });
});
