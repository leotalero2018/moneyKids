import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../i18n/index.js';
import { VoiceProvider } from '../voice/VoiceContext.js';
import { installFakeSpeech, uninstallFakeSpeech } from '../test/fakeSpeech.js';
import type { PunishmentEntry } from '../lib/punishments.js';
import { PunishmentCard } from './PunishmentCard.js';

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { uninstallFakeSpeech(); });

const entry = (over: Partial<PunishmentEntry> = {}): PunishmentEntry =>
  ({ id: 'a', type: 'punishment', amount: 2000, reason: 'hit', note: '', at: new Date(), ...over });

const card = (e: PunishmentEntry, autoSpeak = false, onDone = vi.fn()) => (
  <VoiceProvider player={{ play: async () => {}, stop: () => {} }} manifestUrl="/none.json">
    <PunishmentCard entry={e} balance={10000} currency="COP" autoSpeak={autoSpeak} onDone={onDone} />
  </VoiceProvider>
);

describe('PunishmentCard', () => {
  it.each([
    ['hit', '👊', 'porque pegaste'], ['shout', '🗣️', 'porque gritaste'], ['mess', '🧸', 'porque no recogiste'],
    ['ignored', '🙉', 'porque no hiciste caso'], ['lie', '🤥', 'porque dijiste mentiras'],
  ])('%s: the picture, the amount and why', (reason, picture, why) => {
    render(card(entry({ reason })));
    const box = screen.getByTestId('punishment-card');
    expect(box).toHaveTextContent(picture);
    expect(box).toHaveTextContent(new RegExp(`Te quitaron \\$\\s*2\\.000 ${why}\\.`));
    expect(box).toHaveTextContent(/Ahora tienes \$\s*10\.000\./);
  });

  it('other, or a reason this version does not know: the amount and the note, never a raw key', () => {
    const { rerender } = render(card(entry({ reason: 'other', note: 'Rompiste el vaso' })));
    for (const reason of ['other', 'xyz', undefined]) {
      rerender(card(entry({ reason, note: 'Rompiste el vaso' })));
      const box = screen.getByTestId('punishment-card');
      expect(box).toHaveTextContent(/Te quitaron \$\s*2\.000\./);
      expect(box).toHaveTextContent('“Rompiste el vaso”');
      expect(box).not.toHaveTextContent(/kidPunish|undefined/);
    }
  });

  it('a return is good news', () => {
    render(card(entry({ type: 'punishment-undo', reason: undefined, undoes: 'x' })));
    expect(screen.getByTestId('punishment-card')).toHaveTextContent(/💚.*Te devolvieron \$\s*2\.000\..*Ahora tienes/);
  });

  it('Entendido closes it', async () => {
    const onDone = vi.fn();
    render(card(entry(), false, onDone));
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('reads itself once, with the note and money in words; Escuchar repeats it', async () => {
    const speech = installFakeSpeech();
    const e = entry({ note: 'Pídele perdón' });
    const { rerender } = render(card(e, true));
    await waitFor(() => expect(speech.spoken).toHaveLength(1));
    expect(speech.spoken[0]!.text)
      .toMatch(/^Te quitaron 2[.,]?000 pesos.* porque pegaste\. Pídele perdón\. Ahora tienes 10[.,]?000 pesos.*\.$/);
    rerender(card({ ...e }, true));
    await new Promise((r) => setTimeout(r, 500));
    expect(speech.spoken).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Escuchar' }));
    expect(speech.spoken).toHaveLength(2);
  });

  it('phones list their voices late: it reads itself when one appears', async () => {
    const speech = installFakeSpeech({ voices: [] });
    render(card(entry(), true));
    await new Promise((r) => setTimeout(r, 400));
    expect(speech.spoken).toHaveLength(0);
    speech.setVoices([{ lang: 'es-CO', name: 'es' }]);
    await waitFor(() => expect(speech.spoken).toHaveLength(1));
  });

  it('a phone that blocks speech until a tap: the first tap reads the card instead of closing it', async () => {
    const speech = installFakeSpeech({ blocked: true });
    const onDone = vi.fn();
    render(card(entry(), true, onDone));
    await new Promise((r) => setTimeout(r, 400));
    expect(speech.spoken).toHaveLength(0);
    speech.blocked = false;
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(speech.spoken).toHaveLength(1);
    expect(speech.spoken[0]!.text).toContain('porque pegaste');
    expect(onDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('a phone whose voice never starts costs one tap at most', async () => {
    installFakeSpeech({ blocked: true });
    const onDone = vi.fn();
    render(card(entry(), true, onDone));
    await new Promise((r) => setTimeout(r, 400));
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('stops talking when it closes', async () => {
    const speech = installFakeSpeech();
    const { unmount } = render(card(entry(), true));
    await waitFor(() => expect(speech.spoken).toHaveLength(1));
    const before = speech.cancelCount;
    unmount();
    expect(speech.cancelCount).toBeGreaterThan(before);
  });

  it('without autoSpeak it stays quiet, and without a voice there is no Escuchar', async () => {
    const speech = installFakeSpeech();
    const { unmount } = render(card(entry()));
    await new Promise((r) => setTimeout(r, 400));
    expect(speech.spoken).toHaveLength(0);
    unmount();
    uninstallFakeSpeech();
    render(card(entry(), true));
    expect(screen.queryByRole('button', { name: 'Escuchar' })).toBeNull();
    expect(screen.getByTestId('punishment-card')).toHaveTextContent('porque pegaste');
  });
});
