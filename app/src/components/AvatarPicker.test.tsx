import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../i18n/index.js';
import { AvatarPicker } from './AvatarPicker.js';

beforeAll(async () => { await initI18n('es'); });

const show = (steps: number) => {
  const onPick = vi.fn();
  render(<AvatarPicker value={null} steps={steps} onPick={onPick} />);
  return onPick;
};

describe('AvatarPicker', () => {
  it('shows the 30 free ones, then 12 special ones under their own heading', () => {
    show(0);
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')!);
    expect(names).toHaveLength(42);
    expect(names[29]).toBe('Estrella');
    expect(names[30]).toMatch(/^Robot/);
    expect(screen.getByRole('heading', { name: 'Amigos del mapa' })).toBeInTheDocument();
  });

  it('at 5 steps Robot can be picked; Pavo real is locked and says 5 more', async () => {
    const onPick = show(5);
    await userEvent.click(screen.getByRole('button', { name: 'Robot' }));
    expect(onPick).toHaveBeenCalledWith('robot');
    const locked = screen.getByRole('button', { name: 'Pavo real, bloqueado: faltan 5 pasos' });
    expect(locked).toBeDisabled();
    expect(locked).toHaveTextContent('🔒 5');
  });

  it('one step short says 1 paso', () => {
    show(4);
    expect(screen.getByRole('button', { name: 'Robot, bloqueado: falta 1 paso' })).toBeDisabled();
  });

  it('with no steps every free avatar still works', async () => {
    const onPick = show(0);
    await userEvent.click(screen.getByRole('button', { name: 'Tiranosaurio' }));
    expect(onPick).toHaveBeenCalledWith('trex');
  });
});
