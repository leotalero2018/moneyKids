import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

// __dirname, not import.meta.url: Playwright loads specs as CommonJS
const here = __dirname;
const PROJECT = 'money-kids-test';

async function wipe(): Promise<void> {
  for (const url of [
    `http://127.0.0.1:8480/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`,
  ]) {
    const res = await fetch(url, { method: 'DELETE' });
    if (!res.ok) throw new Error(`wipe failed: ${url} ${res.status}`);
  }
}

test.beforeEach(async () => { await wipe(); });

test('a punishment: the parent takes money, the kid learns why, the parent gives it back', async ({ page }: { page: Page }) => {
  // --- parent: family and kid ---
  await page.goto('/');
  await page.getByLabel(/correo/i).fill(`e2e-${Date.now()}@example.test`);
  await page.getByLabel(/contraseña/i).fill('test-password');
  await page.getByRole('button', { name: /crear cuenta/i }).click();
  await page.getByLabel(/nombre de la familia/i).fill('Talero');
  await page.getByLabel(/moneda/i).selectOption('COP');
  await page.getByRole('button', { name: /crear familia/i }).click();
  await expect(page.getByRole('heading', { name: /facturas pendientes/i })).toBeVisible();
  await page.goto('/kids');
  await page.getByLabel(/^nombre$/i).fill('Mia');
  await page.getByLabel(/año de nacimiento/i).selectOption('2016');
  await page.getByRole('button', { name: /agregar niño/i }).click();
  const card = page.getByRole('group', { name: /Mia/ });
  await card.getByRole('button', { name: /mostrar código/i }).click();
  const code = (await card.getByTestId('join-code').textContent())!.trim();

  // --- kid: earns 5.000 ---
  await page.goto('/kid');
  await page.getByLabel(/código/i).fill(code);
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: /Hola, Mia/ })).toBeVisible();
  await page.goto('/kid/new');
  await page.getByRole('button', { name: /ayudar/i }).click();
  await page.getByLabel(/qué hiciste/i).fill('Lavé los platos');
  await page.getByLabel(/cuánto/i).fill('5000');
  await page.getByRole('button', { name: /guardar/i }).click();
  await expect(page.getByText(/ahora puedes agregar fotos/i)).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /agregar foto/i }).click();
  await (await chooser).setFiles(resolve(here, 'fixtures/photo.png'));
  await expect(page.getByText('(1/8)')).toBeVisible();
  const send = page.getByRole('button', { name: /enviar/i });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText(/esperando respuesta/i)).toBeVisible();
  await page.goto('/inbox');
  await page.getByRole('link', { name: /Mia/ }).click();
  await page.getByRole('button', { name: /^aprobar$/i }).click();
  await expect(page.getByText(/monto aprobado/i)).toBeVisible();
  await page.goto('/kid');
  await expect(page.getByTestId('spendable')).toContainText('5.000');

  // --- parent: takes 2.000 away, after the pause ---
  await page.goto('/progress');
  const form = page.getByRole('group', { name: 'Quitar dinero' });
  await form.getByRole('radio', { name: /Pegó/ }).check({ force: true });
  await form.getByLabel(/cuánto/i).fill('2000');
  await form.getByLabel(/nota para/i).fill('Pídele perdón');
  await form.getByRole('button', { name: 'Quitar dinero' }).click();
  await expect(form.getByText(/Pasará de \$\s*5\.000 a \$\s*3\.000/)).toBeVisible();
  await form.getByRole('button', { name: 'Sí, quitar' }).click();
  await expect(page.getByTestId('wallet').getByText(/Castigo: pegó — Pídele perdón/)).toBeVisible();

  // --- kid: sees it once, and can look it up later ---
  await page.goto('/kid');
  const notice = page.getByTestId('punishment-card');
  await expect(notice).toContainText(/Te quitaron \$\s*2\.000 porque pegaste\./);
  await expect(notice).toContainText('Pídele perdón');
  await expect(page.getByTestId('spendable')).toContainText('3.000');
  await notice.getByRole('button', { name: 'Entendido' }).click();
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('spendable')).toContainText('3.000');
  await page.waitForTimeout(1500);
  await expect(notice).toBeHidden();
  await page.goto('/kid/invoices');
  await expect(page.getByRole('heading', { name: 'Dinero que me quitaron' })).toBeVisible();

  // --- parent: gives it back; the kid hears the good news ---
  await page.goto('/progress');
  await page.getByRole('button', { name: 'Devolver' }).click();
  await page.getByRole('button', { name: 'Sí, devolver' }).click();
  await expect(page.getByTestId('wallet').getByText('Castigo devuelto')).toBeVisible();
  await page.goto('/kid');
  await expect(notice).toContainText(/Te devolvieron \$\s*2\.000/);
  await expect(page.getByTestId('spendable')).toContainText('5.000');
});
