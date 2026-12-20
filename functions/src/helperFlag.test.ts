import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { flagFromTurnCore } from './helperFlag.js';
import { onHelperTurn } from './index.js';

let db: Firestore;
const REDIRECT = "Eso es importante, cuéntaselo a un adulto que te cuide";

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('families').doc('fam1'));
  await db.doc('families/fam1/helperSessions/s1').set({ flagged: false, flagReasons: [] });
});

const read = async () => (await db.doc('families/fam1/helperSessions/s1').get()).data()!;

describe('flagFromTurnCore', () => {
  it('a flag turn sets flagged and records its reason', async () => {
    expect(await flagFromTurnCore(db, 'fam1', 's1', { who: 'flag', text: ' unsafe_home ' })).toBe(true);
    const s = await read();
    expect(s.flagged).toBe(true);
    expect(s.flagReasons).toEqual(['unsafe_home']);
  });

  it('an empty flag reason falls back to tell_an_adult', async () => {
    await flagFromTurnCore(db, 'fam1', 's1', { who: 'flag', text: '  ' });
    expect((await read()).flagReasons).toEqual(['tell_an_adult']);
  });

  it("a helper turn with the redirect line flags with reason 'redirect'", async () => {
    expect(await flagFromTurnCore(db, 'fam1', 's1', { who: 'helper', text: REDIRECT })).toBe(true);
    const s = await read();
    expect(s.flagged).toBe(true);
    expect(s.flagReasons).toEqual(['redirect']);
  });

  it('a kid turn saying the redirect line does not flag', async () => {
    expect(await flagFromTurnCore(db, 'fam1', 's1', { who: 'kid', text: REDIRECT })).toBe(false);
    expect((await read()).flagged).toBe(false);
  });

  it('a normal helper turn leaves flagged false', async () => {
    expect(await flagFromTurnCore(db, 'fam1', 's1', { who: 'helper', text: 'Great idea!' })).toBe(false);
    const s = await read();
    expect(s.flagged).toBe(false);
    expect(s.flagReasons).toEqual([]);
  });

  it('a second flag adds a reason and keeps flagged true', async () => {
    await flagFromTurnCore(db, 'fam1', 's1', { who: 'flag', text: 'a' });
    await flagFromTurnCore(db, 'fam1', 's1', { who: 'helper', text: REDIRECT });
    const s = await read();
    expect(s.flagged).toBe(true);
    expect(s.flagReasons).toEqual(['a', 'redirect']);
  });

  it('the same turn delivered twice, even at once, leaves one reason', async () => {
    // Firestore triggers are at-least-once
    const turn = { who: 'flag', text: 'a' };
    await Promise.all([flagFromTurnCore(db, 'fam1', 's1', turn), flagFromTurnCore(db, 'fam1', 's1', turn)]);
    await flagFromTurnCore(db, 'fam1', 's1', turn);
    expect(await read()).toEqual({ flagged: true, flagReasons: ['a'] });
  });

  it('a late redelivery does not mark a conversation the parent already read as unread', async () => {
    const turn = { who: 'flag', text: 'a' };
    await flagFromTurnCore(db, 'fam1', 's1', turn);
    const seen = new Date('2026-12-15T16:00:00Z');
    await db.doc('families/fam1/helperSessions/s1').update({ seenByParentAt: seen });
    await flagFromTurnCore(db, 'fam1', 's1', turn);
    expect((await read()).seenByParentAt.toDate()).toEqual(seen);
  });

  it('a forged harmless helper turn cannot clear a flag', async () => {
    await flagFromTurnCore(db, 'fam1', 's1', { who: 'flag', text: 'a' });
    await flagFromTurnCore(db, 'fam1', 's1', { who: 'helper', text: 'Todo bien' });
    expect(await read()).toEqual({ flagged: true, flagReasons: ['a'] });
  });

  it('does nothing when the session doc does not exist', async () => {
    expect(await flagFromTurnCore(db, 'fam1', 'nope', { who: 'flag', text: 'x' })).toBe(false);
    expect((await db.doc('families/fam1/helperSessions/nope').get()).exists).toBe(false);
  });
});

describe('onHelperTurn trigger', () => {
  // The trigger updates the session doc. Listening to turn creation only is
  // what keeps that write from starting it again.
  it('fires on a created turn, never on the session doc it writes', () => {
    const trigger = (onHelperTurn as unknown as { __endpoint: { eventTrigger: {
      eventType: string; eventFilterPathPatterns?: Record<string, string>;
    } } }).__endpoint.eventTrigger;
    expect(trigger.eventType).toBe('google.cloud.firestore.document.v1.created');
    expect(trigger.eventFilterPathPatterns?.document)
      .toBe('families/{familyId}/helperSessions/{sessionId}/turns/{turnId}');
  });
});
