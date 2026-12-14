import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { doc, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { parentFb, kidBundle, kidBundleFor, switchKidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { initI18n } from '../../i18n/index.js';
import { clearFirestoreData, seedDoc, signInTestKid, signInTestParent } from '../../test/emulator.js';
import { listKidProfiles } from '../../kid/kidProfiles.js';
import { discardKidApp } from '../../kid/kidSessionReset.js';
import { kv } from '../../lib/storage.js';
import { JoinKid } from './JoinKid.js';

const familyId = 'famJK';

beforeAll(async () => { await initI18n('es'); });
beforeEach(async () => { await clearFirestoreData(); await signOut(kidBundle().auth); });
// a test that adds a kid leaves a second app behind: discard it, and put the
// device back on its first kid for the next test
afterEach(async () => {
  for (const p of listKidProfiles()) {
    if (p.appName !== 'kid') await discardKidApp(kidBundleFor(p.appName));
  }
  kv().removeItem('mk.kidProfiles');
  kv().removeItem('mk.kidProfiles.active');
  switchKidBundle('kid');
});

async function joinCode(): Promise<string> {
  await signInTestParent('joinkidparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), {
    role: 'parent', displayName: 'Leo',
  });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  await seedDoc(`families/${familyId}/kids/k1`, {
    name: 'Mia', birthYear: 2016, deductionsEnabled: false,
    spendableBalance: 0, savingsBalance: 0,
  });
  const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
  return data.code;
}

describe('JoinKid', () => {
  it('signs the kid in on the kid instance, leaving the parent session alone', async () => {
    const code = await joinCode();
    const parentUid = parentFb.auth.currentUser!.uid;
    render(<JoinKid />);
    await userEvent.type(screen.getByLabelText(/código/i), code.toLowerCase());
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    await waitFor(() => expect(kidBundle().auth.currentUser).not.toBeNull(), { timeout: 5000 });
    // the uid is family-namespaced, and the claims carry the identity
    expect(kidBundle().auth.currentUser!.uid).toBe(`kid_${familyId}_k1`);
    const claims = (await kidBundle().auth.currentUser!.getIdTokenResult()).claims;
    expect(claims.role).toBe('kid');
    expect(claims.familyId).toBe(familyId);
    expect(claims.kidId).toBe('k1');
    // and the parent is still signed in on the other instance
    expect(parentFb.auth.currentUser!.uid).toBe(parentUid);
  });

  it('shows one error for a wrong, used, or malformed code', async () => {
    render(<JoinKid />);
    for (const bad of ['ABCD2345', 'nope', '']) {
      await userEvent.clear(screen.getByLabelText(/código/i));
      if (bad) await userEvent.type(screen.getByLabelText(/código/i), bad);
      await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    }
    expect(kidBundle().auth.currentUser).toBeNull();
  });

  it('adding a second kid keeps the first signed in, each on an app of their own', async () => {
    const code1 = await joinCode();
    await seedDoc(`families/${familyId}/kids/k2`, {
      name: 'Sib', birthYear: 2018, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
    const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k2' });
    await signInTestKid(code1);
    const first = kidBundle();

    render(<JoinKid adding />);
    await userEvent.type(screen.getByLabelText(/código/i), data.code);
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    await waitFor(() => expect(kidBundle().app.name).not.toBe('kid'), { timeout: 5000 });

    expect(kidBundle().auth.currentUser!.uid).toBe(`kid_${familyId}_k2`);
    expect(first.auth.currentUser!.uid).toBe(`kid_${familyId}_k1`); // never signed out
    expect(listKidProfiles().map((p) => p.kidId)).toEqual(['k2']);
    // switching back needs no code
    switchKidBundle('kid');
    expect(kidBundle().auth.currentUser!.uid).toBe(`kid_${familyId}_k1`);
  });

  it('a failed join on a new app leaves nothing behind', async () => {
    render(<JoinKid adding />);
    await userEvent.type(screen.getByLabelText(/código/i), 'ABCD2345');
    await userEvent.click(screen.getByRole('button', { name: /entrar/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(listKidProfiles()).toEqual([]);
    expect(kidBundle().app.name).toBe('kid');
  });
});
