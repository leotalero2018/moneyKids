import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pig } from './Pig.js';

describe('Pig', () => {
  it('renders a named button and calls onTap when tapped', async () => {
    const onTap = vi.fn();
    render(<Pig label="Cerdito" onTap={onTap} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cerdito' }));
    expect(onTap).toHaveBeenCalledTimes(1);
  });
  it('renders a named image without onTap', () => {
    render(<Pig label="Cerdito" />);
    expect(screen.getByRole('img', { name: 'Cerdito' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('reflects the mood in data-mood and defaults to idle', () => {
    const { rerender } = render(<Pig label="p" mood="cheering" />);
    expect(screen.getByRole('img')).toHaveAttribute('data-mood', 'cheering');
    rerender(<Pig label="p" />);
    expect(screen.getByRole('img')).toHaveAttribute('data-mood', 'idle');
  });
  it('puts data-mood on the button and sizes the svg', () => {
    render(<Pig label="p" mood="sad" size={100} onTap={() => {}} />);
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('data-mood', 'sad');
    const svg = btn.querySelector('svg')!;
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '100');
  });
});
