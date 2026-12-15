import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../i18n/index.js';
import { clearPin, setPin } from '../../lib/pin.js';
import { KidProfiles } from './KidProfiles.js';

beforeAll(async () => { await initI18n('es'); });
afterEach(() => { clearPin(); });

const renderProfiles = () => render(<MemoryRouter><KidProfiles /></MemoryRouter>);

describe('KidProfiles: adding a kid', () => {
  it('asks for the adult PIN first when one is set', async () => {
    await setPin('4321');
    renderProfiles();
    await userEvent.click(screen.getByRole('button', { name: /agregar otro niño/i }));
    expect(screen.queryByLabelText(/código/i)).toBeNull();
    await userEvent.type(screen.getByLabelText(/escribe el pin/i), '1111');
    await userEvent.click(screen.getByRole('button', { name: /^entrar$/i }));
    expect(await screen.findByText(/ese pin no es correcto/i)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/escribe el pin/i));
    await userEvent.type(screen.getByLabelText(/escribe el pin/i), '4321');
    await userEvent.click(screen.getByRole('button', { name: /^entrar$/i }));
    expect(await screen.findByLabelText(/código/i)).toBeInTheDocument();
  });

  it('goes straight to the code without a PIN (the code itself comes from a parent)', async () => {
    renderProfiles();
    await userEvent.click(screen.getByRole('button', { name: /agregar otro niño/i }));
    expect(await screen.findByLabelText(/código/i)).toBeInTheDocument();
  });
});

describe('KidProfiles: adult steps act at once', () => {
  it('the PIN step and the code step are outside read-first', async () => {
    await setPin('4321');
    renderProfiles();
    await userEvent.click(screen.getByRole('button', { name: /agregar otro niño/i }));
    expect(screen.getByRole('button', { name: /^entrar$/i }).closest('[data-read-first="off"]')).not.toBeNull();
    await userEvent.type(screen.getByLabelText(/escribe el pin/i), '4321');
    await userEvent.click(screen.getByRole('button', { name: /^entrar$/i }));
    const code = await screen.findByLabelText(/código/i);
    expect(code.closest('[data-read-first="off"]')).not.toBeNull();
  });
});
