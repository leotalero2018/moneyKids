export interface HelperTurn {
  who: 'kid' | 'helper' | 'flag';
  text: string;
  callId?: string;
}

const KID_TRANSCRIPT = 'conversation.item.input_audio_transcription.completed';
const HELPER_TRANSCRIPTS = ['response.output_audio_transcript.done', 'response.audio_transcript.done'];
const FUNCTION_CALL_DONE = 'response.function_call_arguments.done';
const ACTIVITY_EVENTS = ['input_audio_buffer.speech_started', 'response.created'];

function asRecord(event: unknown): Record<string, unknown> | null {
  return event !== null && typeof event === 'object' ? (event as Record<string, unknown>) : null;
}

export function turnFromEvent(event: unknown): HelperTurn | null {
  const e = asRecord(event);
  if (!e || typeof e.type !== 'string') return null;

  if (e.type === KID_TRANSCRIPT || HELPER_TRANSCRIPTS.includes(e.type)) {
    const text = typeof e.transcript === 'string' ? e.transcript.trim() : '';
    if (!text) return null;
    return { who: e.type === KID_TRANSCRIPT ? 'kid' : 'helper', text };
  }

  if (e.type === FUNCTION_CALL_DONE && e.name === 'tell_an_adult') {
    let text = '';
    try {
      const reason = (JSON.parse(String(e.arguments)) as { reason?: unknown } | null)?.reason;
      if (typeof reason === 'string') text = reason;
    } catch {
      text = '';
    }
    return { who: 'flag', text, callId: typeof e.call_id === 'string' ? e.call_id : '' };
  }

  return null;
}

export function isActivityEvent(event: unknown): boolean {
  const e = asRecord(event);
  return !!e && typeof e.type === 'string' && ACTIVITY_EVENTS.includes(e.type);
}
