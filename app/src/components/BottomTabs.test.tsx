import { describe, it, expect, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../i18n/index.js';
import { KID_TABS } from '../kid/kidRoutes.js';
import { BottomTabs } from './BottomTabs.js';

beforeAll(async () => { await initI18n('es'); });

function currentTabsAt(path: string): string[] {
  render(<MemoryRouter initialEntries={[path]}><BottomTabs tabs={KID_TABS} /></MemoryRouter>);
  return screen.getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.getAttribute('aria-label')!);
}

describe('kid BottomTabs', () => {
  it('lights only "Mis facturas" on an invoice opened from the list', () => {
    expect(currentTabsAt('/kid/invoice/abc')).toEqual(['Mis facturas']);
  });

  it('lights only "Inicio" on the kid home', () => {
    expect(currentTabsAt('/kid')).toEqual(['Inicio']);
  });

  it('does not also light "Inicio" on another kid page', () => {
    expect(currentTabsAt('/kid/invoices')).toEqual(['Mis facturas']);
  });
});
