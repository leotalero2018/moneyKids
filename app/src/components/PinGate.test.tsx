import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { initI18n } from '../i18n/index.js';
import { setPin, lockParentView, clearPin } from '../lib/pin.js';
import { PinGate, NoPinBanner } from './PinGate.js';
import { forgetKidProfile, listKidProfiles, rememberKidProfile } from '../kid/kidProfiles.js';
import { resetKidLaunchForTests } from '../kid/kidLaunch.js';

beforeAll(async () => { await initI18n('es'); });
beforeEach(() => {
  clearPin();
  for (const p of listKidProfiles()) forgetKidProfile(p.appName);
  resetKidLaunchForTests(false);
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/kid" element={<p>perfiles de niños</p>} />
        <Route path="*" element={<PinGate><p>secreto</p></PinGate>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PinGate', () => {
  it('passes children through when unlocked', () => {
    render(<PinGate><p>secreto</p></PinGate>);
    expect(screen.getByText('secreto')).toBeInTheDocument();
  });
  it('hides children while locked and reveals them on the right pin', async () => {
    await setPin('1234');
    lockParentView();
    renderAt('/inbox');
    expect(screen.queryByText('secreto')).toBeNull();
    await userEvent.type(screen.getByLabelText(/pin/i), '9999');
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('secreto')).toBeNull();
    await userEvent.clear(screen.getByLabelText(/pin/i));
    await userEvent.type(screen.getByLabelText(/pin/i), '1234');
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    await waitFor(() => expect(screen.getByText('secreto')).toBeInTheDocument());
  });

  it('offers a way to the kids\' profiles while locked, so a kid is never stuck', async () => {
    await setPin('1234');
    lockParentView();
    renderAt('/inbox');
    await userEvent.click(screen.getByRole('link', { name: /perfiles de los niños/i }));
    expect(await screen.findByText('perfiles de niños')).toBeInTheDocument();
  });

  it('a launch at / on a kid\'s phone (locked, kids joined) opens the kids\' profiles', async () => {
    await setPin('1234');
    lockParentView();
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    resetKidLaunchForTests(true);
    renderAt('/');
    expect(await screen.findByText('perfiles de niños')).toBeInTheDocument();
  });

  it('stays on the PIN when no kid has joined this phone', async () => {
    await setPin('1234');
    lockParentView();
    resetKidLaunchForTests(true);
    renderAt('/');
    expect(screen.getByLabelText(/pin/i)).toBeInTheDocument();
    expect(screen.queryByText('perfiles de niños')).toBeNull();
  });

  it('nudges toward Settings while no PIN is set, and says nothing once there is one', async () => {
    const { unmount } = render(<MemoryRouter><NoPinBanner /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /crea un pin/i })).toHaveAttribute('href', '/settings');
    unmount();
    await setPin('1234');
    render(<MemoryRouter><NoPinBanner /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: /crea un pin/i })).toBeNull();
  });
});
