import { describe, it, expect, vi, afterEach } from 'vitest';
import { IDEAS_MODEL, generateIdeas, moderate } from './openaiIdeas.js';
import { IDEAS_SCHEMA, type IdeasPromptInput } from './ideasPrompt.js';

afterEach(() => vi.unstubAllGlobals());

const input: IdeasPromptInput = {
  topic: 'space', category: null, ageMode: '5-8', lang: 'en', currency: 'USD',
  activities: [], price: { min: 1, median: 2, max: 3, byPillar: {} },
};

describe('generateIdeas', () => {
  it('POSTs the strict schema with the bearer key and returns ideas', async () => {
    const ideas = [{ titleEs: 'a' }];
    const body = { output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ideas }) }] }] };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateIdeas('k', input)).toEqual(ideas);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers.Authorization).toBe('Bearer k');
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe(IDEAS_MODEL);
    expect(sent.text.format).toMatchObject({ type: 'json_schema', strict: true, schema: IDEAS_SCHEMA });
    expect(typeof sent.instructions).toBe('string');
    expect(sent.store).toBe(false);
    expect(sent.max_output_tokens).toBe(2500);
  });

  it('throws openai <status> without the body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('secret body k', { status: 429 })));
    const err = await generateIdeas('k', input).catch((e) => e);
    expect(err.message).toBe('openai 429');
  });

  it('throws on an unparsable or refused response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ output: [] }), { status: 200 })));
    await expect(generateIdeas('k', input)).rejects.toThrow();
  });
});

describe('moderate', () => {
  it('maps results[].flagged', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ results: [{ flagged: false }, { flagged: true }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await moderate('k', ['a', 'b'])).toEqual([false, true]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/moderations');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers.Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body)).toEqual({ model: 'omni-moderation-latest', input: ['a', 'b'] });
  });

  it('throws openai <status> on non-2xx and on a mismatched result count', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', { status: 500 })));
    await expect(moderate('k', ['a'])).rejects.toThrow('openai 500');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ results: [] }), { status: 200 })));
    await expect(moderate('k', ['a'])).rejects.toThrow();
  });
});
