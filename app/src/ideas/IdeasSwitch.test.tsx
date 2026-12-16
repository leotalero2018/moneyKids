import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { collection, doc, getDocFromServer, query, writeBatch } from 'firebase/firestore';
import { IDEAS_CONSENT_VERSION } from '@money-kids/shared';
import { auth, db } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { useCollection } from '../hooks/useCollection.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { IdeasSwitch, type IdeasKid } from './IdeasSwitch.js';

const f = vi.hoisted(() => ({ fail: false }));
vi.mock('firebase/firestore', async (orig) => {
  const actual = await orig<typeof import('firebase/firestore')>();
  return {
    ...actual,
    updateDoc: (...a: Parameters<typeof actual.updateDoc>) =>
      f.fail ? Promise.reject(new Error('permission-denied')) : actual.updateDoc(...a),
  };
});

const familyId = 'famIdeasSwitch';

// Live like the Kids screen: the switch reflects what the kid doc says.
function Harness() {
  const kids = useCollection<IdeasKid>(query(collection(db, `families/${familyId}/kids`)));
  const kid = kids.docs[0];
  if (!kid) return null;
  return <IdeasSwitch familyId={familyId} kid={kid} />;
}

const kidDoc = () => getDocFromServer(doc(db, `families/${familyId}/kids/k1`));
const baseKid = { name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0 };
const withConsent = (enabled: boolean) => ({
  ...baseKid, ideasEnabled: enabled,
  ideasConsent: { byUid: 'someone', at: new Date('2026-01-01T00:00:00Z'), textVersion: IDEAS_CONSENT_VERSION },
});

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => {
  f.fail = false;
  await clearFirestoreData();
  await signInTestParent('ideasswitchparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
});

describe('IdeasSwitch', () => {
  it('writes consent only after Activar, with byUid and the text version', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Ideas con IA' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ideas con IA' });
    expect(dialog).toHaveTextContent(/OpenAI/);
    expect(dialog).toHaveTextContent(/quitamos los nombres de tu familia/i);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    // asking is not agreeing: nothing is written while the dialog is open
    expect((await kidDoc()).get('ideasEnabled')).toBeUndefined();
    expect((await kidDoc()).get('ideasConsent')).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('ideasEnabled')).toBe(true);
      expect(k.get('ideasConsent.byUid')).toBe(auth.currentUser!.uid);
      expect(k.get('ideasConsent.textVersion')).toBe(IDEAS_CONSENT_VERSION);
      expect(k.get('ideasConsent.at')).toBeTruthy();
    });
    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
  });

  it('cancel leaves it off and writes nothing', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('switch')).not.toBeChecked();
    const k = await kidDoc();
    expect(k.get('ideasEnabled')).toBeUndefined();
    expect(k.get('ideasConsent')).toBeUndefined();
  });

  it('Escape cancels the dialog', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await kidDoc()).get('ideasEnabled')).toBeUndefined();
  });

  it('turning off keeps the consent record', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, withConsent(true));
    render(<Harness />);
    const sw = await screen.findByRole('switch');
    await waitFor(() => expect(sw).toBeChecked());
    await userEvent.click(sw);
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('ideasEnabled')).toBe(false);
      expect(k.get('ideasConsent.byUid')).toBe('someone');
    });
  });

  it('with current consent, turning on does not ask again nor rewrite who agreed', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, withConsent(false));
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('ideasEnabled')).toBe(true);
      expect(k.get('ideasConsent.byUid')).toBe('someone');
    });
  });

  it('shows an error and leaves the kid unchanged when the write fails', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    f.fail = true;
    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(await screen.findByRole('button', { name: 'Activar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/algo salió mal/i);
    expect(screen.getByRole('switch')).not.toBeChecked();
    expect((await kidDoc()).get('ideasEnabled')).toBeUndefined();
  });
});
