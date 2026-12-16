import { test, expect, type Page } from '@playwright/test';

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

test('kid asks for an AI idea, parent changes the price and approves it, it shows on the kid Home', async ({ page, browser }, testInfo) => {
  // --- parent: family, kid, one activity ---
  await page.goto('/');
  await page.getByLabel(/correo/i).fill(`e2e-${Date.now()}@example.test`);
  await page.getByLabel(/contraseña/i).fill('test-password');
  await page.getByRole('button', { name: /crear cuenta/i }).click();
  await page.getByLabel(/nombre de la familia/i).fill('Talero');
  await page.getByLabel(/moneda/i).selectOption('COP');
  await page.getByRole('button', { name: /crear familia/i }).click();
  await expect(page.getByRole('heading', { name: /facturas pendientes/i })).toBeVisible();

  await page.goto('/activities');
  await page.getByLabel(/^título$/i).fill('Leer un libro');
  await page.getByLabel(/^descripción$/i).fill('Leer un capítulo y contarlo');
  await page.getByLabel(/precio sugerido/i).fill('5000');
  await page.getByRole('button', { name: /crear actividad/i }).click();
  await expect(page.getByText('Leer un libro').first()).toBeVisible();

  await page.goto('/kids');
  await page.getByLabel(/^nombre$/i).fill('Mia');
  await page.getByLabel(/año de nacimiento/i).selectOption('2016');
  await page.getByRole('button', { name: /agregar niño/i }).click();
  const card = page.getByRole('group', { name: /Mia/ });
  await card.getByRole('button', { name: /mostrar código/i }).click();
  const code = (await card.getByTestId('join-code').textContent())!.trim();

  // --- parent: turn on "Ideas con IA" and accept the consent dialog ---
  const sw = card.getByRole('switch', { name: /ideas con ia/i });
  await sw.click();
  const dialog = page.getByRole('dialog', { name: /ideas con ia/i });
  await expect(dialog).toContainText(/OpenAI/);
  await dialog.getByRole('button', { name: /^activar$/i }).click();
  await expect(sw).toBeChecked();

  // --- kid (own browser context, so the parent session stays signed in) ---
  const kidCtx = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const kid: Page = await kidCtx.newPage();
  let title = '';
  try {
    await kid.goto('/kid');
    await kid.getByLabel(/código/i).fill(code);
    await kid.getByRole('button', { name: /entrar/i }).click();
    await expect(kid.getByRole('heading', { name: /Hola, Mia/ })).toBeVisible();

    await kid.getByRole('link', { name: /más ideas/i }).first().click();
    await expect(kid).toHaveURL(/\/kid\/ideas/);
    await kid.getByRole('button', { name: /^aprender$/i }).click();
    const ideas = kid.getByTestId('idea');
    await expect(ideas.first()).toBeVisible();
    title = (await ideas.first().getByRole('heading').textContent())!.trim();
    await ideas.first().getByRole('button', { name: /pedir esta actividad/i }).click();
    await expect(ideas.first()).toContainText(/esperando a mamá o papá/i);

    // --- parent: the Inbox card, then the request ---
    await page.goto('/inbox');
    const inboxCard = page.getByRole('link', { name: /ideas que pidieron \(1\)/i });
    await expect(inboxCard).toBeVisible();
    await inboxCard.click();
    await expect(page).toHaveURL(/\/ideas/);
    const request = page.getByRole('group', { name: title });
    await expect(request).toBeVisible();
    await request.getByLabel(/precio sugerido/i).fill('7000');
    await request.getByRole('button', { name: /^aprobar$/i }).click();
    await expect(page.getByText(`«${title}» ya está en Actividades`)).toBeVisible();

    // --- kid: the approved activity is on Home (the list updates live) ---
    await kid.goto('/kid');
    await expect(kid.getByText(title).first()).toBeVisible();
  } finally {
    await kidCtx.close();
  }

  // the new activity exists with the price the parent set (poll: the write must land first)
  const head = { Authorization: 'Bearer owner' };
  const REST = `http://127.0.0.1:8480/v1/projects/${PROJECT}/databases/(default)/documents`;
  await expect.poll(async () => {
    const families = (await (await fetch(`${REST}/families`, { headers: head })).json())
      .documents as { name: string }[] | undefined;
    const familyId = families?.[0]?.name.split('/').pop();
    if (!familyId) return undefined;
    const acts = (await (await fetch(`${REST}/families/${familyId}/activities`, { headers: head }))
      .json()).documents as { fields: { titleEs?: { stringValue?: string }; suggestedPrice?: { integerValue?: string } } }[] | undefined;
    return acts?.find((a) => a.fields.titleEs?.stringValue === title)?.fields.suggestedPrice?.integerValue;
  }, { timeout: 15_000 }).toBe('7000');
});
