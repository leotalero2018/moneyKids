import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  addDoc, collection, disableNetwork, doc, enableNetwork, getDocsFromServer, serverTimestamp, writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { clearFirestoreData, signInTestParent } from '../test/emulator.js';
import { SessionProvider } from '../session/SessionContext.js';
import { ACTIVITY_ICONS } from '../lib/activityIcons.js';
import { Activities } from './Activities.js';

const familyId = 'famA';

beforeAll(async () => { await initI18n('es'); });

beforeEach(async () => {
  await clearFirestoreData();
  await signInTestParent('actparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
});

function renderScreen() {
  return render(<SessionProvider><Activities /></SessionProvider>);
}

describe('Activities', () => {
  it('seeds the starter catalog and shows it grouped by pillar', async () => {
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /catálogo/i }));
    await waitFor(async () => {
      const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
      expect(activities.size).toBe(8);
      // every seeded doc must satisfy the activity rules, including attribution
      expect(activities.docs[0]!.get('createdBy')).toBe(auth.currentUser!.uid);
      expect(activities.docs[0]!.get('active')).toBe(true);
      for (const d of activities.docs) expect(ACTIVITY_ICONS).toContain(d.get('icon'));
    });
    expect(await screen.findByRole('heading', { name: /Lee un libro/ })).toBeInTheDocument();
  });

  it('creates a custom activity and deactivates it', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Ordena tu cuarto');
    await userEvent.type(screen.getByLabelText(/precio/i), '2000');
    await userEvent.selectOptions(screen.getByLabelText(/categoría/i), 'help');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));

    const card = await screen.findByRole('group', { name: /Ordena tu cuarto/ });
    await userEvent.click(within(card).getByRole('checkbox', { name: /activa/i }));
    // the default 1s waitFor is tight for a write round trip when the whole
    // suite is running against one emulator
    await waitFor(async () => {
      const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
      expect(activities.docs[0]!.get('active')).toBe(false);
      // attribution survives the edit unchanged
      expect(activities.docs[0]!.get('createdBy')).toBe(auth.currentUser!.uid);
    }, { timeout: 5000 });
  });

  it('rejects a title longer than the rules allow, before writing', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'x'.repeat(81));
    await userEvent.type(screen.getByLabelText(/precio/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
    expect(activities.size).toBe(0);
  });

  it('asks for a title when it is empty, rather than calling it too long', async () => {
    renderScreen();
    await screen.findByLabelText(/título/i);
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/escribe un título/i);
  });

  it('rejects a negative price instead of saving it as positive', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Precio negativo');
    await userEvent.type(screen.getByLabelText(/precio/i), '-5');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/mayor que 0/i);
    const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
    expect(activities.size).toBe(0);
  });

  it('keeps what the parent typed next while the last save is still confirming', async () => {
    renderScreen();
    const titleBox = await screen.findByLabelText(/título/i);
    await userEvent.type(titleBox, 'Primera');
    await userEvent.type(screen.getByLabelText(/precio/i), '3000');
    // offline, the save waits for the server, but the list already shows it
    await disableNetwork(db);
    try {
      await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
      expect(await screen.findByRole('heading', { name: 'Primera' })).toBeInTheDocument();
      // the parent goes on to the next one before the server confirms
      await userEvent.clear(titleBox);
      await userEvent.type(titleBox, 'Segunda');
    } finally {
      await enableNetwork(db);
    }
    await waitFor(async () => {
      expect((await getDocsFromServer(collection(db, `families/${familyId}/activities`))).size).toBe(1);
    });
    await screen.findByRole('status'); // the first save has settled
    // nothing changes under the parent's fingers, not even the price they kept
    expect(titleBox).toHaveValue('Segunda');
    expect(screen.getByLabelText(/precio/i)).toHaveValue('3000');
  });

  it('confirms when an activity was created', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Lava los platos');
    await userEvent.type(screen.getByLabelText(/precio/i), '2000');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/actividad creada/i);
    // left untouched, the form clears for the next one
    expect(screen.getByLabelText(/título/i)).toHaveValue('');
    expect(screen.getByLabelText(/precio/i)).toHaveValue('');
  });

  it('offers an icon radio group that follows the pillar until one is picked', async () => {
    renderScreen();
    const group = await screen.findByRole('radiogroup', { name: /imagen/i });
    expect(within(group).getAllByRole('radio')).toHaveLength(ACTIVITY_ICONS.length);
    expect(within(group).getByRole('radio', { name: 'Libros' })).toBeChecked();
    await userEvent.selectOptions(screen.getByLabelText(/categoría/i), 'courage');
    expect(within(group).getByRole('radio', { name: 'León' })).toBeChecked();
    await userEvent.click(within(group).getByRole('radio', { name: 'Perro' }));
    await userEvent.selectOptions(screen.getByLabelText(/categoría/i), 'ideas');
    expect(within(group).getByRole('radio', { name: 'Perro' })).toBeChecked();
  });

  it('saves the picked icon, and the pillar default when none was picked', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Pasea al perro');
    await userEvent.type(screen.getByLabelText(/precio/i), '2000');
    await userEvent.selectOptions(screen.getByLabelText(/categoría/i), 'help');
    await userEvent.click(screen.getByRole('radio', { name: 'Perro' }));
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    await waitFor(async () => {
      const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
      expect(activities.docs[0]!.get('icon')).toBe('dog');
    }, { timeout: 5000 });

    await userEvent.type(screen.getByLabelText(/título/i), 'Otra');
    await userEvent.type(screen.getByLabelText(/precio/i), '1000');
    await userEvent.selectOptions(screen.getByLabelText(/categoría/i), 'courage');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    await waitFor(async () => {
      const activities = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
      expect(activities.docs.map((d) => d.get('icon')).sort()).toEqual(['dog', 'lion']);
    }, { timeout: 5000 });
  });

  it('changes the picture of an icon-less activity and leaves the other fields alone', async () => {
    const ref = await addDoc(collection(db, `families/${familyId}/activities`), {
      titleEs: 'Vieja', titleEn: 'Old', descriptionEs: 'd', descriptionEn: 'd',
      suggestedPrice: 3000, category: 'courage', repeatable: false, active: true,
      createdBy: auth.currentUser!.uid, createdAt: serverTimestamp(),
    });
    const before = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!.data();
    renderScreen();
    const card = await screen.findByRole('group', { name: /Vieja/ });
    await userEvent.click(within(card).getByRole('button', { name: /cambiar imagen/i }));
    expect(within(card).getByRole('radio', { name: 'León' })).toBeChecked();
    await userEvent.click(within(card).getByRole('radio', { name: 'Gato' }));
    await userEvent.click(within(card).getByRole('button', { name: /guardar/i }));
    await waitFor(async () => {
      const snap = await getDocsFromServer(collection(db, `families/${familyId}/activities`));
      const after = snap.docs.find((d) => d.id === ref.id)!.data();
      expect(after.icon).toBe('cat');
      const { icon: _icon, ...rest } = after;
      expect(rest).toEqual(before);
    }, { timeout: 5000 });
  });

  it('hints, without blocking, when another active activity already uses the picked icon', async () => {
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /catálogo/i }));
    await screen.findByRole('heading', { name: /Lee un libro/ });
    // the starter catalog uses the book; the default for "learn" is the book
    expect(await screen.findByRole('note')).toHaveTextContent(/ya usa este dibujo/i);
    const group = screen.getByRole('radiogroup', { name: /imagen/i });
    await userEvent.click(within(group).getByRole('radio', { name: /gato/i }));
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('deletes an activity only after the parent confirms', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Borrar esta');
    await userEvent.type(screen.getByLabelText(/precio/i), '2000');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    const card = await screen.findByRole('group', { name: /Borrar esta/ });

    // the first press only asks; cancelling keeps the activity
    await userEvent.click(within(card).getByRole('button', { name: /^eliminar$/i }));
    expect(within(card).getByText(/no se puede deshacer/i)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: /cancelar/i }));
    expect((await getDocsFromServer(collection(db, `families/${familyId}/activities`))).size).toBe(1);

    await userEvent.click(within(card).getByRole('button', { name: /^eliminar$/i }));
    await userEvent.click(within(card).getByRole('button', { name: /sí, eliminar/i }));
    await waitFor(async () => {
      expect((await getDocsFromServer(collection(db, `families/${familyId}/activities`))).size).toBe(0);
    }, { timeout: 5000 });
    await waitFor(() => expect(screen.queryByRole('group', { name: /Borrar esta/ })).toBeNull());
  });

  it('edits the title, description, price and repeat of an activity', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Ordena tu cuarto');
    await userEvent.type(screen.getByLabelText(/precio/i), '2000');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    const card = await screen.findByRole('group', { name: /Ordena tu cuarto/ });

    await userEvent.click(within(card).getByRole('button', { name: /^editar$/i }));
    const title = within(card).getByLabelText(/título/i);
    await userEvent.clear(title);
    await userEvent.type(title, 'Ordena y aspira tu cuarto');
    await userEvent.type(within(card).getByLabelText(/descripción/i), 'Incluye debajo de la cama');
    const price = within(card).getByLabelText(/precio/i);
    expect(price).toHaveValue('2000'); // prefilled in major units
    await userEvent.clear(price);
    await userEvent.type(price, '3500');
    await userEvent.click(within(card).getByRole('checkbox', { name: /se puede repetir/i }));
    await userEvent.click(within(card).getByRole('button', { name: /guardar/i }));

    await waitFor(async () => {
      const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
      // a custom activity has one text for both languages, so both follow
      expect(act.get('titleEs')).toBe('Ordena y aspira tu cuarto');
      expect(act.get('titleEn')).toBe('Ordena y aspira tu cuarto');
      expect(act.get('descriptionEs')).toBe('Incluye debajo de la cama');
      expect(act.get('suggestedPrice')).toBe(3500);
      expect(act.get('repeatable')).toBe(false);
      expect(act.get('createdBy')).toBe(auth.currentUser!.uid);
    }, { timeout: 5000 });
    expect(await screen.findByRole('group', { name: /Ordena y aspira tu cuarto/ })).toBeInTheDocument();
  });

  it('keeps the other language when editing a translated activity', async () => {
    await addDoc(collection(db, `families/${familyId}/activities`), {
      titleEs: 'Lee un libro', titleEn: 'Read a book', descriptionEs: 'es', descriptionEn: 'en',
      suggestedPrice: 5000, category: 'learn', repeatable: true, active: true,
      createdBy: auth.currentUser!.uid, createdAt: serverTimestamp(),
    });
    renderScreen();
    const card = await screen.findByRole('group', { name: /Lee un libro/ });
    await userEvent.click(within(card).getByRole('button', { name: /^editar$/i }));
    const title = within(card).getByLabelText(/título/i);
    await userEvent.clear(title);
    await userEvent.type(title, 'Lee dos libros');
    await userEvent.click(within(card).getByRole('button', { name: /guardar/i }));
    await waitFor(async () => {
      const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
      expect(act.get('titleEs')).toBe('Lee dos libros');
      expect(act.get('titleEn')).toBe('Read a book');
    }, { timeout: 5000 });
  });

  it('rejects an invalid edit and keeps the stored activity', async () => {
    renderScreen();
    await userEvent.type(await screen.findByLabelText(/título/i), 'Saca la basura');
    await userEvent.type(screen.getByLabelText(/precio/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /crear actividad/i }));
    const card = await screen.findByRole('group', { name: /Saca la basura/ });
    await userEvent.click(within(card).getByRole('button', { name: /^editar$/i }));
    const price = within(card).getByLabelText(/precio/i);
    await userEvent.clear(price);
    await userEvent.type(price, '-5');
    await userEvent.click(within(card).getByRole('button', { name: /guardar/i }));
    expect(await within(card).findByRole('alert')).toHaveTextContent(/mayor que 0/i);
    const act = (await getDocsFromServer(collection(db, `families/${familyId}/activities`))).docs[0]!;
    expect(act.get('suggestedPrice')).toBe(1000);
  });
});
