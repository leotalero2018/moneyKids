import { IDEAS_SCHEMA, ideasInstructions, type IdeasPromptInput } from './ideasPrompt.js';

// Verified on OpenAI's docs (developers.openai.com/api/docs/models/gpt-5.4-mini
// and /api/docs/pricing, 2026-12-16): gpt-5.4-mini supports Structured Outputs
// on v1/responses; $0.75 per 1M input tokens, $4.50 per 1M output tokens.
// Reasoning effort defaults to "none", which is right for a short creative task.
// (gpt-5.4-nano is $0.20 / $1.25 if cost ever matters more than quality.)
export const IDEAS_MODEL = 'gpt-5.4-mini';

const TIMEOUT_MS = 20_000;
/** 3–5 ideas in two languages fit well under this; it caps the cost of a runaway reply. */
const MAX_OUTPUT_TOKENS = 2500;
const RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MODERATIONS_URL = 'https://api.openai.com/v1/moderations';

function headers(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };
}

/** Returns the parsed `ideas` array, unvalidated. Never includes the response body in errors. */
export async function generateIdeas(apiKey: string, input: IdeasPromptInput): Promise<unknown[]> {
  const res = await fetch(RESPONSES_URL, {
    method: 'POST',
    headers: headers(apiKey),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      model: IDEAS_MODEL,
      instructions: ideasInstructions(input),
      input: 'Suggest the ideas now.',
      store: false,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      text: { format: { type: 'json_schema', name: 'activity_ideas', strict: true, schema: IDEAS_SCHEMA } },
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}`);
  const data = (await res.json()) as {
    output?: { type?: string; content?: { type?: string; text?: unknown }[] }[];
  };
  const part = data.output
    ?.filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .find((c) => c.type === 'output_text' && typeof c.text === 'string');
  if (!part) throw new Error('openai response had no text');
  let parsed: unknown;
  try {
    parsed = JSON.parse(part.text as string);
  } catch {
    throw new Error('openai response was not JSON');
  }
  const ideas = (parsed as { ideas?: unknown } | null)?.ideas;
  if (!Array.isArray(ideas)) throw new Error('openai response had no ideas');
  return ideas;
}

/** true = flagged. One entry per input text. */
export async function moderate(apiKey: string, texts: string[]): Promise<boolean[]> {
  const res = await fetch(MODERATIONS_URL, {
    method: 'POST',
    headers: headers(apiKey),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({ model: 'omni-moderation-latest', input: texts }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}`);
  const data = (await res.json()) as { results?: { flagged?: unknown }[] };
  if (!Array.isArray(data.results) || data.results.length !== texts.length) {
    throw new Error('openai moderation response had an unexpected shape');
  }
  return data.results.map((r) => r.flagged === true);
}
