import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

// __dirname, not import.meta.url: Playwright loads specs as CommonJS
const here = __dirname;
const PROJECT = 'money-kids-test';
const REST = `http://127.0.0.1:8480/v1/projects/${PROJECT}/databases/(default)/documents`;

async function wipe(): Promise<void> {
  for (const url of [
    `http://127.0.0.1:8480/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`,
  ]) {
    const res = await fetch(url, { method: 'DELETE' });
    if (!res.ok) throw new Error(`wipe failed: ${url} ${res.status}`);
  }
}

/** Reads the first activity id from the emulator, waiting until the write has
 *  reached the server: the UI shows it from the local cache before the commit. */
async function firstActivityId(): Promise<string> {
  const head = { Authorization: 'Bearer owner' };
  let id: string | undefined;
  await expect.poll(async () => {
    const families = (await (await fetch(`${REST}/families`, { headers: head })).json())
      .documents as { name: string }[] | undefined;
    const familyId = families?.[0]?.name.split('/').pop();
    if (!familyId) return undefined;
    const acts = (await (await fetch(`${REST}/families/${familyId}/activities`, { headers: head }))
      .json()).documents as { name: string }[] | undefined;
    id = acts?.[0]?.name.split('/').pop();
    return id;
  }, { timeout: 15_000 }).toBeTruthy();
  return id!;
}

test.beforeEach(async () => { await wipe(); });

test('parent enables helper, kid talks, parent reads it on the invoice and in Progreso', async ({ page }: { page: Page }) => {
  // the fake connection: no microphone, no OpenAI. Three events, 50 ms apart.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__MK_FAKE_REALTIME__ = [
      { type: 'conversation.item.input_audio_transcription.completed', transcript: '¿cómo empiezo?' },
      { type: 'response.output_audio_transcript.done', transcript: 'Primero elige un libro' },
      {
        type: 'response.function_call_arguments.done', name: 'tell_an_adult',
        arguments: '{"reason":"prueba"}', call_id: 'c1',
      },
    ];
  });

  // --- parent: family, kid, activity ---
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
  const activityId = await firstActivityId();

  await page.goto('/kids');
  await page.getByLabel(/^nombre$/i).fill('Mia');
  await page.getByLabel(/año de nacimiento/i).selectOption('2016');
  await page.getByRole('button', { name: /agregar niño/i }).click();
  const card = page.getByRole('group', { name: /Mia/ });
  await card.getByRole('button', { name: /mostrar código/i }).click();
  const code = (await card.getByTestId('join-code').textContent())!.trim();

  // --- parent: turn on "Asistente de voz" and accept the consent dialog ---
  const sw = card.getByRole('switch', { name: /asistente de voz/i });
  await sw.click();
  const dialog = page.getByRole('dialog', { name: /asistente de voz/i });
  await expect(dialog).toContainText(/OpenAI/);
  await dialog.getByRole('button', { name: /^activar$/i }).click();
  await expect(sw).toBeChecked();

  // --- kid: join, open the activity, talk to the helper ---
  await page.goto('/kid');
  await page.getByLabel(/código/i).fill(code);
  await page.getByRole('button', { name: /entrar/i }).click();
  await expect(page.getByRole('heading', { name: /Hola, Mia/ })).toBeVisible();

  await page.goto(`/kid/new?activity=${activityId}`);
  await expect(page.getByTestId('activity-head')).toContainText('Leer un libro');
  await page.getByLabel(/qué hiciste/i).fill('Leí un capítulo y te lo conté');
  await page.getByRole('button', { name: /guardar/i }).click();
  await expect(page.getByText(/ahora puedes agregar fotos/i)).toBeVisible();

  await page.getByRole('button', { name: /^Ayúdame$/ }).click();
  const sheet = page.getByRole('dialog', { name: /asistente de voz/i });
  await expect(sheet.getByText('¿cómo empiezo?')).toBeVisible();
  await expect(sheet.getByText('Primero elige un libro')).toBeVisible();
  await sheet.getByRole('button', { name: /^terminar$/i }).click();
  await expect(sheet.getByText(/cuando termines, toca/i)).toBeVisible();
  await sheet.getByRole('button', { name: /^cerrar$/i }).click();
  await expect(sheet).toHaveCount(0);

  // --- kid: photo, then send ---
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /agregar foto/i }).click();
  await (await chooser).setFiles(resolve(here, 'fixtures/photo.png'));
  await expect(page.getByText('(1/8)')).toBeVisible();
  const send = page.getByRole('button', { name: /enviar/i });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page).toHaveURL(/\/kid\/invoices/);
  await expect(page.getByText(/esperando respuesta/i)).toBeVisible();

  // --- parent: Niños shows the unread warning ---
  await page.goto('/kids');
  const badge = page.getByRole('link', { name: /conversación con el asistente por revisar/i });
  await expect(badge).toBeVisible();

  // --- parent: Progreso lists it, flagged, with its invoice; opening it marks it read ---
  await badge.click();
  await expect(page).toHaveURL(/\/progress\?kid=/);
  const conv = page.getByRole('group', { name: /conversaciones con el asistente/i });
  const row = conv.getByRole('button', { name: /Leer un libro/ });
  await expect(row).toContainText('⚠️');
  await expect(row).toContainText('prueba');
  await expect(row).toContainText(/con factura/i);
  await row.click();
  await expect(conv.getByText('Primero elige un libro')).toBeVisible();

  // the badge goes away once a parent has read the conversation
  await page.goto('/kids');
  await expect(page.getByRole('group', { name: /Mia/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /conversación con el asistente por revisar/i })).toHaveCount(0);

  // --- parent: the transcript on the invoice (reading it would also clear the warning) ---
  await page.goto('/inbox');
  await page.getByRole('link', { name: /Mia/ }).click();
  const asked = page.getByRole('group', { name: /lo que preguntó al asistente/i });
  await expect(asked.getByText('¿cómo empiezo?')).toBeVisible();
  await expect(asked.getByText('Primero elige un libro')).toBeVisible();
});
