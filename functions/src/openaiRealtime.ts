import { HELPER_TOOLS } from './helperPrompt.js';

export type RealtimeSessionConfig = Record<string, unknown>;

// Ruling (OpenAI docs, 2026-12-15): gpt-realtime-2.1-mini is the distilled,
// lower-cost realtime model. "marin" is a built-in GA voice.
export const HELPER_MODEL = 'gpt-realtime-2.1-mini';
export const HELPER_VOICE = 'marin';

// A spoken reply is 1-3 short sentences; this caps each response.
export const HELPER_MAX_OUTPUT_TOKENS = 250;

const CLIENT_SECRETS_URL = 'https://api.openai.com/v1/realtime/client_secrets';

export function realtimeSessionConfig(instructions: string, lang: 'es' | 'en'): RealtimeSessionConfig {
  return {
    type: 'realtime',
    model: HELPER_MODEL,
    instructions,
    audio: {
      input: {
        transcription: { model: 'gpt-4o-mini-transcribe', language: lang },
        turn_detection: { type: 'server_vad' },
      },
      output: { voice: HELPER_VOICE },
    },
    tools: HELPER_TOOLS,
    tool_choice: 'auto',
    max_output_tokens: HELPER_MAX_OUTPUT_TOKENS,
  };
}

export async function mintClientSecret(
  apiKey: string,
  session: RealtimeSessionConfig,
  ttlSeconds: number,
): Promise<{ value: string; expiresAt: number }> {
  const res = await fetch(CLIENT_SECRETS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: ttlSeconds }, session }),
  });
  if (!res.ok) throw new Error(`OpenAI client secret request failed (${res.status})`);
  const data = (await res.json()) as { value?: unknown; expires_at?: unknown };
  if (typeof data.value !== 'string' || typeof data.expires_at !== 'number') {
    throw new Error('OpenAI client secret response had an unexpected shape');
  }
  return { value: data.value, expiresAt: data.expires_at };
}
