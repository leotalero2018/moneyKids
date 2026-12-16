import { describe, it, expect, beforeEach, vi } from 'vitest';
import { doc, getDocFromServer, getDocsFromServer, writeBatch } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { IDEAS_CONSENT_VERSION } from '@money-kids/shared';
import { parentFb, kidBundle } from '../firebase.js';
import { callables } from './callables.js';
import { clearFirestoreData, seedDoc, signInTestParent, signInTestKid } from '../test/emulator.js';
import { ideaErrorKey, requestsQuery, setIdeasEnabled, turnIdeasBackOn } from './ideas.js';

const familyId = 'famIdeas';
const idea = {
  titleEs: 'Leer', titleEn: 'Read', descriptionEs: 'd', descriptionEn: 'd',
  category: 'learn', icon: 'book', suggestedPrice: 1000,
};

async function seedRequest(id: string, kidId: string, status: string, at: Date): Promise<void> {
  await seedDoc(`families/${familyId}/activityRequests/${id}`, {
    kidId, searchId: 's1', index: 0, idea, status, createdAt: at,
    decidedBy: null, decidedAt: null, activityId: null,
  });
}

beforeEach(async () => {
  await clearFirestoreData();
  await signOut(kidBundle().auth);
  await signInTestParent('ideasparent');
  const uid = parentFb.auth.currentUser!.uid;
  const batch = writeBatch(parentFb.db);
  batch.set(doc(parentFb.db, 'families', familyId), {
    name: 'T', language: 'es', currency: 'COP', createdBy: uid, deductionRules: [],
  });
  batch.set(doc(parentFb.db, `families/${familyId}/members`, uid), { role: 'parent', displayName: 'Leo' });
  batch.set(doc(parentFb.db, 'parentIndex', uid), { familyId });
  await batch.commit();
  for (const [id, name] of [['k1', 'Mia'], ['k2', 'Sib']] as const) {
    await seedDoc(`families/${familyId}/kids/${id}`, {
      name, birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
    });
  }
});

describe('requestsQuery', () => {
  beforeEach(async () => {
    await seedRequest('old', 'k1', 'approved', new Date('2026-12-01T10:00:00Z'));
    await seedRequest('new', 'k1', 'pending', new Date('2026-12-02T10:00:00Z'));
    await seedRequest('sib', 'k2', 'pending', new Date('2026-12-03T10:00:00Z'));
  });

  it('a kid lists only their own requests, newest first', async () => {
    const { data } = await callables(parentFb).createJoinCode({ familyId, kidId: 'k1' });
    await signInTestKid(data.code);
    const fb = kidBundle();
    const snap = await getDocsFromServer(requestsQuery.forKid(fb.db, familyId, 'k1'));
    expect(snap.docs.map((d) => d.id)).toEqual(['new', 'old']);
  });

  it('a parent lists the pending requests of all kids, newest first', async () => {
    const snap = await getDocsFromServer(requestsQuery.pending(parentFb.db, familyId));
    expect(snap.docs.map((d) => d.id)).toEqual(['sib', 'new']);
  });
});

describe('setIdeasEnabled', () => {
  const kidDoc = () => getDocFromServer(doc(parentFb.db, `families/${familyId}/kids/k1`));

  it('turning on writes the consent the rules accept', async () => {
    await setIdeasEnabled(parentFb, { familyId, kidId: 'k1', enabled: true });
    const k = await kidDoc();
    expect(k.get('ideasEnabled')).toBe(true);
    expect(k.get('ideasConsent.byUid')).toBe(parentFb.auth.currentUser!.uid);
    expect(k.get('ideasConsent.textVersion')).toBe(IDEAS_CONSENT_VERSION);
    expect(k.get('ideasConsent.at')).toBeTruthy();
  });

  it('turning off keeps the consent record', async () => {
    await setIdeasEnabled(parentFb, { familyId, kidId: 'k1', enabled: true });
    await setIdeasEnabled(parentFb, { familyId, kidId: 'k1', enabled: false });
    const k = await kidDoc();
    expect(k.get('ideasEnabled')).toBe(false);
    expect(k.get('ideasConsent.textVersion')).toBe(IDEAS_CONSENT_VERSION);
  });

  it('turning back on with current consent keeps who agreed', async () => {
    await seedDoc(`families/${familyId}/kids/k1`, {
      name: 'Mia', birthYear: 2016, deductionsEnabled: false, spendableBalance: 0, savingsBalance: 0,
      ideasEnabled: false,
      ideasConsent: { byUid: 'someone', at: new Date(), textVersion: IDEAS_CONSENT_VERSION },
    });
    await turnIdeasBackOn(parentFb, { familyId, kidId: 'k1' });
    const k = await kidDoc();
    expect(k.get('ideasEnabled')).toBe(true);
    expect(k.get('ideasConsent.byUid')).toBe('someone');
  });
});

describe('ideaErrorKey', () => {
  const err = (code: string, message: string) => Object.assign(new Error(message), { code: `functions/${code}` });

  it('maps each callable error', () => {
    expect(ideaErrorKey(err('resource-exhausted', 'pending-limit'))).toBe('ideas.errors.pendingLimit');
    expect(ideaErrorKey(err('resource-exhausted', 'daily-limit'))).toBe('ideas.errors.dailyLimit');
    expect(ideaErrorKey(err('already-exists', 'idea already requested'))).toBe('ideas.errors.alreadyRequested');
    expect(ideaErrorKey(err('already-exists', 'already-pending'))).toBe('ideas.errors.alreadyPending');
    expect(ideaErrorKey(err('failed-precondition', 'already-decided'))).toBe('ideas.errors.alreadyDecided');
  });

  it('anything else is a generic error', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(ideaErrorKey(err('internal', 'boom'))).toBe('common.error');
      expect(ideaErrorKey(err('failed-precondition', 'idea is not valid'))).toBe('common.error');
      expect(ideaErrorKey(null)).toBe('common.error');
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });
});
