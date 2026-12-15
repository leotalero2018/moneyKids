import { describe, expect, it } from 'vitest';
import { isActivityEvent, turnFromEvent } from './helperEvents';

describe('turnFromEvent', () => {
  it('maps the kid transcript', () => {
    expect(
      turnFromEvent({
        type: 'conversation.item.input_audio_transcription.completed',
        transcript: 'hola',
      }),
    ).toEqual({ who: 'kid', text: 'hola' });
  });

  it('maps the helper transcript for both event names', () => {
    for (const type of ['response.output_audio_transcript.done', 'response.audio_transcript.done']) {
      expect(turnFromEvent({ type, transcript: 'hola amigo' })).toEqual({
        who: 'helper',
        text: 'hola amigo',
      });
    }
  });

  it('maps tell_an_adult to a flag with the reason and callId', () => {
    expect(
      turnFromEvent({
        type: 'response.function_call_arguments.done',
        name: 'tell_an_adult',
        arguments: '{"reason":"triste"}',
        call_id: 'call_1',
      }),
    ).toEqual({ who: 'flag', text: 'triste', callId: 'call_1' });
  });

  it('gives an empty reason on bad JSON', () => {
    expect(
      turnFromEvent({
        type: 'response.function_call_arguments.done',
        name: 'tell_an_adult',
        arguments: '{nope',
        call_id: 'call_2',
      }),
    ).toEqual({ who: 'flag', text: '', callId: 'call_2' });
  });

  it('ignores other functions and unrelated events', () => {
    expect(
      turnFromEvent({ type: 'response.function_call_arguments.done', name: 'other', arguments: '{}' }),
    ).toBeNull();
    expect(turnFromEvent({ type: 'session.created' })).toBeNull();
    expect(turnFromEvent(null)).toBeNull();
    expect(turnFromEvent('x')).toBeNull();
  });

  it('gives null for blank transcripts', () => {
    expect(
      turnFromEvent({ type: 'conversation.item.input_audio_transcription.completed', transcript: '  \n' }),
    ).toBeNull();
    expect(turnFromEvent({ type: 'response.output_audio_transcript.done', transcript: '' })).toBeNull();
  });

  it('trims the text', () => {
    expect(
      turnFromEvent({ type: 'conversation.item.input_audio_transcription.completed', transcript: ' hi \n' }),
    ).toEqual({ who: 'kid', text: 'hi' });
  });
});

describe('isActivityEvent', () => {
  it('is true for speech started and response created', () => {
    expect(isActivityEvent({ type: 'input_audio_buffer.speech_started' })).toBe(true);
    expect(isActivityEvent({ type: 'response.created' })).toBe(true);
  });
  it('is false otherwise', () => {
    expect(isActivityEvent({ type: 'session.created' })).toBe(false);
    expect(isActivityEvent(undefined)).toBe(false);
  });
});
