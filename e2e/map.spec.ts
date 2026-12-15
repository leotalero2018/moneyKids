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

test('an approved activity moves the kid one stop along the map', async ({ page }: { page: Page }) => {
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

  // --- kid: a fresh trail ---
  await page.goto('/kid');
  await page.getByLabel(/código/i).fill(code);
  await page.getByRole('button', { name: /entrar/i }).click();
  await page.getByRole('link', { name: 'Mapa' }).click();
  const avatar = page.getByTestId('map-avatar');
  await expect(avatar).toHaveAttribute('data-at', '1');
  await expect(page.getByText('Faltan 5 pasos para el cofre')).toBeVisible();

  // scrolling the avatar behind the tab bar must not cover the tabs
  const onTop = await page.evaluate(() => {
    const nav = document.querySelector('nav')!.getBoundingClientRect();
    const el = document.querySelector('[data-testid="map-avatar"]')!;
    const before = el.getBoundingClientRect();
    window.scrollBy(0, before.top + before.height / 2 - (nav.top + nav.height / 2));
    const now = el.getBoundingClientRect();
    const y = now.top + now.height / 2;
    return { overlaps: y > nav.top, tab: !!document.elementFromPoint(now.left + now.width / 2, y)?.closest('nav') };
  });
  expect(onTop).toEqual({ overlaps: true, tab: true });

  // --- kid: sends an invoice, and the next stop waits for a parent ---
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
  await expect(page).toHaveURL(/\/kid\/invoices/);
  await expect(page.getByText(/esperando respuesta/i)).toBeVisible();
  await page.getByRole('link', { name: 'Mapa' }).click();
  await expect(page.locator('[data-stop="1"]')).toHaveAttribute('data-kind', 'waiting');

  // --- parent: approves it ---
  await page.goto('/inbox');
  await page.getByRole('link', { name: /Mia/ }).click();
  await page.getByRole('button', { name: /^aprobar$/i }).click();
  // the callable must come back before leaving the page
  await expect(page.getByText(/monto aprobado/i)).toBeVisible();

  // --- kid: one stop further ---
  await page.goto('/kid/map');
  await expect(avatar).toHaveAttribute('data-at', '2');
  await expect(page.locator('[data-kind="done"]')).toHaveCount(1);
  await expect(page.getByText('Faltan 4 pasos para el cofre')).toBeVisible();
});

test('a kid chooses a path on a small phone, sends, and is back on the map', async ({ page }: { page: Page }) => {
  // --- parent: family, kid, and three activities with titles as long as they come ---
  await page.goto('/');
  await page.getByLabel(/correo/i).fill(`e2e-${Date.now()}@example.test`);
  await page.getByLabel(/contraseña/i).fill('test-password');
  await page.getByRole('button', { name: /crear cuenta/i }).click();
  await page.getByLabel(/nombre de la familia/i).fill('Talero');
  await page.getByLabel(/moneda/i).selectOption('COP');
  await page.getByRole('button', { name: /crear familia/i }).click();
  await expect(page.getByRole('heading', { name: /facturas pendientes/i })).toBeVisible();
  await page.goto('/activities');
  for (const [pillar, title] of [
    ['learn', 'Lee un capítulo entero de tu libro favorito y cuéntamelo hoy'],
    ['help', 'Superorganizadísimamente ordena toda la cocina con tu hermano'],
    ['courage', 'Haz una presentación valiente delante de toda la gran familia'],
  ] as const) {
    await page.getByLabel(/^título$/i).fill(title);
    await page.getByLabel(/^precio/i).first().fill('5000');
    await page.locator('#act-cat').selectOption(pillar);
    await page.getByRole('button', { name: /crear actividad/i }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await page.goto('/kids');
  await page.getByLabel(/^nombre$/i).fill('Mia');
  await page.getByLabel(/año de nacimiento/i).selectOption('2016');
  await page.getByRole('button', { name: /agregar niño/i }).click();
  const card = page.getByRole('group', { name: /Mia/ });
  await card.getByRole('button', { name: /mostrar código/i }).click();
  const code = (await card.getByTestId('join-code').textContent())!.trim();

  // --- kid: three paths, none on top of another or off the screen ---
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/kid');
  await page.getByLabel(/código/i).fill(code);
  await page.getByRole('button', { name: /entrar/i }).click();
  await page.getByRole('link', { name: 'Mapa' }).click();
  const paths = page.getByRole('list', { name: 'Elige tu camino' }).getByRole('link');
  await expect(paths).toHaveCount(3);
  await page.waitForTimeout(800); // they pop in
  const boxes = await paths.evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
  }));
  const avatarTop = (await page.getByTestId('map-avatar').boundingBox())!.y;
  const cardBottom = await page.getByRole('heading', { name: 'Mi camino' })
    .evaluate((h) => h.parentElement!.parentElement!.getBoundingClientRect().bottom);
  expect(boxes[0]!.left).toBeGreaterThanOrEqual(0);
  expect(boxes[0]!.right).toBeLessThanOrEqual(boxes[1]!.left);
  expect(boxes[1]!.right).toBeLessThanOrEqual(boxes[2]!.left);
  expect(boxes[2]!.right).toBeLessThanOrEqual(320);
  for (const b of boxes) {
    expect(b.top).toBeGreaterThanOrEqual(cardBottom);
    expect(b.bottom).toBeLessThanOrEqual(avatarTop);
  }

  // --- kid: takes the Aprender path, sends it, and sees it waiting on the map ---
  await page.getByRole('link', { name: /^Lee un capítulo/ }).click();
  await expect(page.getByTestId('activity-head')).toContainText('Lee un capítulo');
  await page.getByLabel(/qué hiciste/i).fill('Leí el capítulo tres');
  await page.getByRole('button', { name: /guardar/i }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /agregar foto/i }).click();
  await (await chooser).setFiles(resolve(here, 'fixtures/photo.png'));
  await expect(page.getByText('(1/8)')).toBeVisible();
  const send = page.getByRole('button', { name: /enviar/i });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page).toHaveURL(/\/kid\/map$/);
  await expect(page.getByTestId('map-avatar')).toContainText('⏳');
  await expect(paths).toHaveCount(3);
});
