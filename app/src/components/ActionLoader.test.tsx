import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActionLoader } from './ActionLoader.js';
import { Button } from './Button.js';
import { beginAction, resetActions, trackAction, useBusy } from '../lib/actionLoader.js';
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

  it('a sync onClick shows no spinner', async () => {
    render(<Button onClick={() => {}}>Cancelar</Button>);
    const btn = screen.getByRole('button', { name: 'Cancelar' });
    await userEvent.click(btn);
    expect(btn).not.toBeDisabled();
  });
});
