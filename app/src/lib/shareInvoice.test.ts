import { describe, it, expect, beforeAll } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { whatsappLink } from './shareInvoice.js';

beforeAll(async () => { await initI18n('es'); });

const invoice = {
  kidName: 'Mia', title: 'Lee un libro', amount: 5000, currency: 'COP', language: 'es' as const,
  origin: 'https://app.test', invoiceId: 'inv1',
};
const message = (over: Partial<typeof invoice> | { language: 'en' } = {}) => {
  const url = new URL(whatsappLink({ ...invoice, ...over }));
  expect(url.origin + url.pathname).toBe('https://wa.me/');
  return url.searchParams.get('text');
};

describe('the WhatsApp message', () => {
  it('says who sent what for how much, and links to the invoice', () => {
    expect(message()).toBe(
      '🐷 Mia envió una factura: Lee un libro · $ 5.000\n¿La revisas tú?\nhttps://app.test/invoice/inv1',
    );
  });

  it('follows the family\'s language, not the app\'s', () => {
    expect(message({ language: 'en', currency: 'USD', title: 'Read a book' } as never)).toBe(
      '🐷 Mia sent an invoice: Read a book · $50.00\nCan you review it?\nhttps://app.test/invoice/inv1',
    );
  });

  it('keeps every character of the title, on one line', () => {
    expect(message({ title: ' Lavé & sequé #1\n100% 🧽 {{name}} ' })).toContain('factura: Lavé & sequé #1 100% 🧽 {{name}} · ');
  });

  it('cuts a long title to 80 characters', () => {
    expect(message({ title: '🧽'.repeat(200) })).toContain(`: ${'🧽'.repeat(79)}… · `);
  });
});
