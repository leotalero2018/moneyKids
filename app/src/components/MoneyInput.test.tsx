import { describe, it, expect, beforeAll } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../i18n/index.js';
import { MoneyInput } from './MoneyInput.js';

beforeAll(async () => { await initI18n('es'); });

function Harness({ initial = '' }: { initial?: string }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <label htmlFor="m">Precio</label>
      <MoneyInput id="m" value={v} onChange={setV} currency="COP" />
    </>
  );
}

describe('MoneyInput', () => {
  it('shows the currency sign before the box', () => {
    render(<Harness />);
    expect(screen.getByTestId('money-prefix')).toHaveTextContent('$');
  });

  it('previews the amount with thousands separators as it is typed', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('Precio'), '5000');
    expect(screen.getByTestId('money-preview')).toHaveTextContent(/5\.000/);
  });

  it('shows no preview for an empty or unreadable amount', () => {
    render(<Harness initial="abc" />);
    expect(screen.queryByTestId('money-preview')).toBeNull();
  });
});
