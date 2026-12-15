import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  HELPER_MAX_OUTPUT_TOKENS,
  HELPER_MODEL,
  HELPER_VOICE,
  mintClientSecret,
  realtimeSessionConfig,
} from './openaiRealtime.js';
import { HELPER_TOOLS } from './helperPrompt.js';

afterEach(() => vi.unstubAllGlobals());

describe('realtimeSessionConfig', () => {
  it('sets model, voice, transcription, server VAD and tools', () => {
    const c = realtimeSessionConfig('INSTR', 'es') as any;
    expect(c.type).toBe('realtime');
    expect(c.model).toBe(HELPER_MODEL);
    expect(c.instructions).toBe('INSTR');
    expect(c.audio.output.voice).toBe(HELPER_VOICE);
    expect(c.audio.input.transcription).toMatchObject({ language: 'es' });
    expect(c.audio.input.turn_detection.type).toBe('server_vad');
    expect(c.tools).toBe(HELPER_TOOLS);
    expect(HELPER_MAX_OUTPUT_TOKENS).toBe(250);
    expect(c.max_output_tokens).toBe(HELPER_MAX_OUTPUT_TOKENS);
  });
});

describe('mintClientSecret', () => {
  it('POSTs the session with the bearer key and returns value/expiresAt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ value: 'ek_abc', expires_at: 1234 }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const cfg = realtimeSessionConfig('I', 'en');
    const out = await mintClientSecret('sk-test', cfg, 600);
    expect(out).toEqual({ value: 'ek_abc', expiresAt: 1234 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/realtime/client_secrets');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(init.body)).toEqual({
      expires_after: { anchor: 'created_at', seconds: 600 },
      session: cfg,
    });
  });

  it('throws with the status and never the key on non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad sk-test', { status: 401 })));
    const err = await mintClientSecret('sk-test', {}, 600).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('401');
    expect(err.message).not.toContain('sk-test');
  });

  it('throws when the response has no value', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    await expect(mintClientSecret('sk-test', {}, 600)).rejects.toThrow();
  });
});
