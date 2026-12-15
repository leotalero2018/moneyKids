import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { initI18n } from '../i18n/index.js';
import { VoiceRecorder } from './VoiceRecorder.js';

const say = vi.fn(async () => {});
vi.mock('../voice/VoiceContext.js', () => ({ useVoice: () => ({ say }) }));

class StubRecorder {
  static instances: StubRecorder[] = [];
  static isTypeSupported = (t: string) => t === 'audio/webm';
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown, public opts?: { mimeType?: string }) { StubRecorder.instances.push(this); }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array(100)], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

const trackStop = vi.fn();
const getUserMedia = vi.fn();

beforeAll(async () => { await initI18n('es'); });
beforeEach(() => {
  say.mockClear();
  StubRecorder.instances = [];
  trackStop.mockReset();
  getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] });
  vi.stubGlobal('MediaRecorder', StubRecorder);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function startRecording() {
  fireEvent.click(screen.getByRole('button', { name: /grabar mi voz/i }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}

describe('VoiceRecorder', () => {
  it('records, counts seconds, previews, and hands the blob over on ✓', async () => {
    const onRecorded = vi.fn();
    render(<VoiceRecorder onRecorded={onRecorded} />);
    await startRecording();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.getByRole('timer')).toHaveTextContent('3');
    fireEvent.click(screen.getByRole('button', { name: /parar de grabar/i }));
    expect(trackStop).toHaveBeenCalled(); // the mic light goes off
    expect(onRecorded).not.toHaveBeenCalled(); // preview first
    expect(screen.getByRole('button', { name: /escuchar/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /usar esta grabación/i }));
    expect(onRecorded).toHaveBeenCalledTimes(1);
    const blob = onRecorded.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe('audio/webm');
    expect(blob.size).toBe(100);
  });

  it('redo returns to the record button without reporting', async () => {
    const onRecorded = vi.fn();
    render(<VoiceRecorder onRecorded={onRecorded} />);
    await startRecording();
    fireEvent.click(screen.getByRole('button', { name: /parar de grabar/i }));
    fireEvent.click(screen.getByRole('button', { name: /grabar otra vez/i }));
    expect(screen.getByRole('button', { name: /grabar mi voz/i })).toBeInTheDocument();
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it('stops by itself at 30 seconds', async () => {
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    await startRecording();
    await act(async () => { await vi.advanceTimersByTimeAsync(29_000); });
    expect(StubRecorder.instances[0]!.state).toBe('recording');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(StubRecorder.instances[0]!.state).toBe('inactive');
    expect(screen.getByRole('button', { name: /usar esta grabación/i })).toBeInTheDocument();
  });

  it('a denied microphone shows a crossed-out mic and rejects nothing', async () => {
    getUserMedia.mockRejectedValue(new Error('denied'));
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    await startRecording();
    const mic = screen.getByRole('button', { name: /micrófono no está disponible/i });
    expect(mic).toBeDisabled();
  });

  it('no MediaRecorder at all: crossed-out mic from the start', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    expect(screen.getByRole('button', { name: /micrófono no está disponible/i })).toBeDisabled();
  });

  it('a double tap while the mic is opening starts one recording and leaks no stream', async () => {
    let grant!: (m: unknown) => void;
    getUserMedia.mockReset().mockReturnValue(new Promise((r) => { grant = r; }));
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    const button = screen.getByRole('button', { name: /grabar mi voz/i });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    grant({ getTracks: () => [{ stop: trackStop }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(StubRecorder.instances).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /parar de grabar/i }));
    expect(trackStop).toHaveBeenCalledTimes(1);
  });

  it('unmounting mid-recording stops the tracks and the recorder', async () => {
    const { unmount } = render(<VoiceRecorder onRecorded={vi.fn()} />);
    await startRecording();
    unmount();
    expect(trackStop).toHaveBeenCalled();
    expect(StubRecorder.instances[0]!.state).toBe('inactive');
  });

  it('speaks mic_unavailable unprompted only when asked to (5-8)', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const quiet = render(<VoiceRecorder onRecorded={vi.fn()} />);
    expect(say).not.toHaveBeenCalled();
    quiet.unmount();
    render(<VoiceRecorder onRecorded={vi.fn()} speakUnavailable />);
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith('mic_unavailable');
  });

  it('speaks mic_unavailable once when a tap is denied, in any age mode', async () => {
    getUserMedia.mockRejectedValue(new Error('denied'));
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    await startRecording();
    expect(say).toHaveBeenCalledTimes(1);
  });

  it('silent never speaks, even after a denied tap or with speakUnavailable', async () => {
    getUserMedia.mockRejectedValue(new Error('denied'));
    render(<VoiceRecorder onRecorded={vi.fn()} silent speakUnavailable />);
    await startRecording();
    expect(screen.getByRole('button', { name: /micrófono no está disponible/i })).toBeDisabled();
    expect(say).not.toHaveBeenCalled();
  });

  it('acts at once inside a read-first zone: record and stop are toggles, not choices', () => {
    render(<VoiceRecorder onRecorded={vi.fn()} />);
    expect(screen.getByRole('button', { name: /grabar/i }).closest('[data-read-first="off"]')).not.toBeNull();
  });
});
