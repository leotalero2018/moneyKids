import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActionLoader, SHOW_DELAY_MS } from './ActionLoader.js';
import { Button } from './Button.js';
import { MAX_ACTION_MS, beginAction, resetActions, trackAction, useBusy } from '../lib/actionLoader.js';
import { initI18n } from '../i18n/index.js';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { act(() => resetActions()); });

describe('ActionLoader', () => {
  it('an action faster than the delay shows nothing', () => {
    vi.useFakeTimers();
    try {
      render(<ActionLoader />);
      let end!: () => void;
      act(() => { end = beginAction(); });
      act(() => { vi.advanceTimersByTime(SHOW_DELAY_MS - 10); });
      act(() => end());
      act(() => { vi.advanceTimersByTime(SHOW_DELAY_MS); });
      expect(screen.queryByTestId('action-loader')).toBeNull();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('releases only the action that timed out, not one that began later', () => {
    vi.useFakeTimers();
    try {
      render(<ActionLoader />);
      act(() => { void trackAction(new Promise(() => {})); });
      act(() => { vi.advanceTimersByTime(MAX_ACTION_MS - 1000); });
      let later!: () => void;
      act(() => { later = beginAction(); });
      act(() => { vi.advanceTimersByTime(1000 + SHOW_DELAY_MS); });
      expect(screen.getByTestId('action-loader')).toBeInTheDocument(); // the later one still runs
      act(() => later());
      expect(screen.queryByTestId('action-loader')).toBeNull();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('lets go of an action that never settles, like an offline write', () => {
    vi.useFakeTimers();
    try {
      render(<ActionLoader />);
      act(() => { void trackAction(new Promise(() => {})); });
      act(() => { vi.advanceTimersByTime(SHOW_DELAY_MS); });
      expect(screen.getByTestId('action-loader')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(MAX_ACTION_MS); });
      expect(screen.queryByTestId('action-loader')).toBeNull();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('shows while an action runs and hides when it settles', async () => {
    render(<ActionLoader />);
    expect(screen.queryByTestId('action-loader')).toBeNull();
    const d = deferred();
    act(() => { void trackAction(d.promise); });
    expect(await screen.findByTestId('action-loader')).toBeInTheDocument();
    await act(async () => { d.resolve(); await d.promise; });
    await waitFor(() => expect(screen.queryByTestId('action-loader')).toBeNull());
  });

  it('stays up until the last of several actions ends, and ignores a double end', async () => {
    render(<ActionLoader />);
    let a!: () => void;
    let b!: () => void;
    act(() => { a = beginAction(); b = beginAction(); });
    await screen.findByTestId('action-loader');
    act(() => { a(); a(); });
    expect(screen.getByTestId('action-loader')).toBeInTheDocument();
    act(() => { b(); });
    await waitFor(() => expect(screen.queryByTestId('action-loader')).toBeNull());
  });

  it('useBusy drives the loader and ends it on unmount', async () => {
    let set!: (b: boolean) => void;
    function Screen() { const [, setBusy] = useBusy(); set = setBusy; return null; }
    render(<ActionLoader />);
    const screenTree = render(<Screen />);
    act(() => set(true));
    await screen.findByTestId('action-loader');
    screenTree.unmount();
    await waitFor(() => expect(screen.queryByTestId('action-loader')).toBeNull());
  });
});

describe('Button loading', () => {
  it('shows a spinner and blocks taps while its async onClick runs', async () => {
    const d = deferred();
    let calls = 0;
    render(<><ActionLoader /><Button onClick={() => { calls += 1; return d.promise; }}>Guardar</Button></>);
    const btn = screen.getByRole('button', { name: 'Guardar' });
    await userEvent.click(btn);
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(btn);
    expect(calls).toBe(1);
    expect(await screen.findByTestId('action-loader')).toBeInTheDocument();
    await act(async () => { d.reject(new Error('x')); await d.promise.catch(() => {}); });
    await waitFor(() => expect(btn).not.toBeDisabled());
    expect(btn).not.toHaveAttribute('aria-busy');
  });

  it('stays disabled past the loader timeout until its own work settles', async () => {
    vi.useFakeTimers();
    try {
      const d = deferred();
      let calls = 0;
      render(<><ActionLoader /><Button onClick={() => { calls += 1; return d.promise; }}>Pagar</Button></>);
      const btn = screen.getByRole('button', { name: 'Pagar' });
      act(() => { btn.click(); });
      act(() => { vi.advanceTimersByTime(MAX_ACTION_MS + SHOW_DELAY_MS); });
      expect(screen.queryByTestId('action-loader')).toBeNull(); // the global loader let go
      expect(btn).toBeDisabled(); // the button did not
      act(() => { btn.click(); });
      expect(calls).toBe(1);
      await act(async () => { d.resolve(); await d.promise; });
      expect(btn).not.toBeDisabled();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('keeps a caller className alongside its own', () => {
    render(<Button className="extra">Hola</Button>);
    expect(screen.getByRole('button', { name: 'Hola' }).className).toMatch(/extra/);
  });

  it('a sync onClick shows no spinner', async () => {
    render(<Button onClick={() => {}}>Cancelar</Button>);
    const btn = screen.getByRole('button', { name: 'Cancelar' });
    await userEvent.click(btn);
    expect(btn).not.toBeDisabled();
  });
});
