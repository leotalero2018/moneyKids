import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { collection, doc, getDocFromServer, query, writeBatch } from 'firebase/firestore';
import { HELPER_CONSENT_VERSION } from '@money-kids/shared';
import { auth, db, parentFb } from '../firebase.js';
import { initI18n } from '../i18n/index.js';
import { useCollection } from '../hooks/useCollection.js';
import { markSeen } from '../lib/helperSessions.js';
import { clearFirestoreData, seedDoc, signInTestParent } from '../test/emulator.js';
import { HelperFlagBadge, HelperSwitch, type HelperKid } from './HelperSwitch.js';

const f = vi.hoisted(() => ({ fail: false }));
vi.mock('firebase/firestore', async (orig) => {
  const actual = await orig<typeof import('firebase/firestore')>();
  return {
    ...actual,
    updateDoc: (...a: Parameters<typeof actual.updateDoc>) =>
      f.fail ? Promise.reject(new Error('permission-denied')) : actual.updateDoc(...a),
  };
});

const familyId = 'famSwitch';

// Live like the Kids screen: the switch reflects what the kid doc says.
function Harness() {
  const kids = useCollection<HelperKid>(query(collection(db, `families/${familyId}/kids`)));
  const kid = kids.docs[0];
  if (!kid) return null;
  return (
    <MemoryRouter>
      <HelperSwitch familyId={familyId} kid={kid} />
      <HelperFlagBadge familyId={familyId} kidId={kid.id} />
    </MemoryRouter>
  );
}

const kidDoc = () => getDocFromServer(doc(db, `families/${familyId}/kids/k1`));
const baseKid = { name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0 };

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => {
  f.fail = false;
  await clearFirestoreData();
  await signInTestParent('switchparent');
  const uid = auth.currentUser!.uid;
  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(db, 'parentIndex', uid), { familyId });
  await batch.commit();
});

describe('HelperSwitch', () => {
  it('turning on asks for consent and stores byUid and textVersion 1', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Asistente de voz' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'Tu hijo habla con un asistente de inteligencia artificial (OpenAI) que lo guía en la actividad. Su voz se envía a OpenAI; guardamos solo el texto, que verás en cada factura.',
    );
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('helperEnabled')).toBe(true);
      expect(k.get('helperConsent.byUid')).toBe(auth.currentUser!.uid);
      expect(k.get('helperConsent.textVersion')).toBe(1);
      expect(k.get('helperConsent.at')).toBeTruthy();
    });
    expect(HELPER_CONSENT_VERSION).toBe(1);
    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
  });

  it('cancel leaves it off', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('switch')).not.toBeChecked();
    const k = await kidDoc();
    expect(k.get('helperEnabled')).toBeUndefined();
    expect(k.get('helperConsent')).toBeUndefined();
  });

  it('Escape cancels the dialog', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await kidDoc()).get('helperEnabled')).toBeUndefined();
  });

  it('turning off keeps the consent record', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, {
      ...baseKid, helperEnabled: true,
      helperConsent: { byUid: 'someone', at: new Date('2026-01-01T00:00:00Z'), textVersion: 1 },
    });
    render(<Harness />);
    const sw = await screen.findByRole('switch');
    await waitFor(() => expect(sw).toBeChecked());
    await userEvent.click(sw);
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('helperEnabled')).toBe(false);
      expect(k.get('helperConsent.byUid')).toBe('someone');
      expect(k.get('helperConsent.textVersion')).toBe(1);
    });
  });

  it('with current consent, turning on does not ask again', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, {
      ...baseKid, helperEnabled: false,
      helperConsent: { byUid: 'someone', at: new Date('2026-01-01T00:00:00Z'), textVersion: 1 },
    });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('switch'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(async () => {
      const k = await kidDoc();
      expect(k.get('helperEnabled')).toBe(true);
      expect(k.get('helperConsent.byUid')).toBe('someone');
    });
  });

  it('shows an error and leaves the kid unchanged when the write fails', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    render(<Harness />);
    f.fail = true;
    // turning on with consent: the dialog closes, the failure must still show
    await userEvent.click(await screen.findByRole('switch'));
    await userEvent.click(await screen.findByRole('button', { name: 'Activar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/algo salió mal/i);
    expect(screen.getByRole('switch')).not.toBeChecked();
    expect((await kidDoc()).get('helperEnabled')).toBeUndefined();
  });

  it('shows an error when turning on with current consent or turning off fails', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, {
      ...baseKid, helperEnabled: false,
      helperConsent: { byUid: 'someone', at: new Date('2026-01-01T00:00:00Z'), textVersion: 1 },
    });
    render(<Harness />);
    f.fail = true;
    const sw = await screen.findByRole('switch');
    await userEvent.click(sw);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((await kidDoc()).get('helperEnabled')).toBe(false);
    f.fail = false;
    await userEvent.click(sw);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await waitFor(() => expect(sw).toBeChecked());
    f.fail = true;
    await userEvent.click(sw);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((await kidDoc()).get('helperEnabled')).toBe(true);
  });

  it('a flagged unseen session shows ⚠️ on the card; once seen it disappears', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, baseKid);
    await seedDoc(`families/${familyId}/helperSessions/s1`, {
      kidId: 'k1', activityId: 'a1', activityTitle: 'Lavar', flagged: true, flagReasons: ['x'],
      invoiceId: null, seenByParentAt: null,
    });
    render(<Harness />);
    const badge = await screen.findByRole('link', { name: /conversación/i });
    expect(badge).toHaveTextContent('⚠️');
    expect(badge).toHaveAttribute('href', '/progress?kid=k1');
    await markSeen(parentFb, familyId, 's1');
    await waitFor(() => expect(screen.queryByRole('link', { name: /conversación/i })).toBeNull());
  });
});
