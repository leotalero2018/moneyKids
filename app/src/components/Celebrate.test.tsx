import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { initI18n } from '../i18n/index.js';
import { VoiceProvider, type VoicePlayer } from '../voice/VoiceContext.js';
import { Celebrate } from './Celebrate.js';

beforeAll(async () => { await initI18n('es'); });

const IDS = ['cheer_approved', 'lead_you_got', 'n7', 'thousand', 'cur_COP_many', 'lead_and', 'n2', 'went_to_savings', 'cheer_generic'];
function setup(onDone = vi.fn()) {
  const manifest: Record<string, string> = {};
  for (const id of IDS) manifest[`es/${id}`] = `voice/es/${id}.mp3`;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => manifest })));
  const play = vi.fn<(urls: string[]) => Promise<void>>(async () => {});
  const player: VoicePlayer = { play, stop: vi.fn() };
  render(
    <StrictMode>
      <VoiceProvider player={player} manifestUrl="/m.json">
        <Celebrate net={7000} savings={2000} currency="COP" onDone={onDone} />
      </VoiceProvider>
    </StrictMode>,
  );
  return { play, onDone };
}

describe('Celebrate', () => {
  it('says the approval and both amounts in one atomic line, once', async () => {
    const { play } = setup();
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]![0]).toEqual([
      'cheer_approved', 'lead_you_got', 'n7', 'thousand', 'cur_COP_many',
      'lead_and', 'n2', 'thousand', 'cur_COP_many', 'went_to_savings',
    ].map((id) => `/voice/es/${id}.mp3`));
  });

  it('is a status with both amounts, dismissible by tap and by the labelled close button', async () => {
    const { onDone } = setup();
    expect(screen.getByRole('status')).toHaveTextContent(/7[.,]?000/);
    expect(screen.getByRole('status')).toHaveTextContent(/2[.,]?000/);
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId('celebrate'));
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it('dismisses itself after 4 seconds', async () => {
    vi.useFakeTimers();
    try {
      const { onDone } = setup();
      await act(async () => { vi.advanceTimersByTime(4100); });
      expect(onDone).toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
