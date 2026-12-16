import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { requestActivityCore, decideActivityRequestCore } from './activityRequests.js';

let db: Firestore;
const kidAuth = { uid: 'kid_fam1_k1', token: { role: 'kid', familyId: 'fam1', kidId: 'k1' } } as never;
const kid2Auth = { uid: 'kid_fam1_k2', token: { role: 'kid', familyId: 'fam1', kidId: 'k2' } } as never;
const parentAuth = { uid: 'p1', token: {} } as never;
const parent2Auth = { uid: 'p2', token: {} } as never;
// 10:00 in Bogota on 2026-12-15
const NOW = new Date('2026-12-15T15:00:00Z');
const now = () => NOW;

const idea = (n: number, tag = '') => ({
  titleEs: `Idea número ${n}${tag}`, titleEn: `Idea number ${n}${tag}`,
  descriptionEs: `Algo bonito ${n}.`, descriptionEn: `Something nice ${n}.`,
  category: 'learn', icon: 'book', suggestedPrice: 5000,
});

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

async function search(id: string, kidId = 'k1', count = 5, tag = '') {
  await db.doc(`families/fam1/ideaSearches/${id}`).set({
    kidId, topic: 't', category: null, source: 'ai',
    ideas: Array.from({ length: count }, (_, i) => idea(i, tag)), createdAt: Timestamp.fromDate(NOW),
  });
}

beforeEach(async () => {
  await db.recursiveDelete(db.collection('families').doc('fam1'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP', createdBy: 'p1' });
  await db.doc('families/fam1/members/p1').set({ role: 'parent', displayName: 'Luna' });
  await db.doc('families/fam1/members/p2').set({ role: 'parent', displayName: 'Sol' });
  await db.doc('families/fam1/kids/k1').set({ name: 'Mia' });
  await db.doc('families/fam1/kids/k2').set({ name: 'Tom' });
  await search('s1');
  await search('s2');
  await search('sk2', 'k2', 5, ' B');
  // a sibling's search that holds the same ideas as k1's s1
  await search('sk2same', 'k2');
});

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => `${e.code}:${e.message}`);
const request = (searchId: string, index: number, auth = kidAuth) =>
  requestActivityCore(db, auth, { familyId: 'fam1', searchId, index }, now);
const decide = (requestId: string, decision: string, edits?: unknown, auth = parentAuth) =>
  decideActivityRequestCore(db, auth, { familyId: 'fam1', requestId, decision, edits });
const activities = async () => (await db.collection('families/fam1/activities').get()).docs;

describe('requestActivityCore', () => {
  it('creates a pending request for the kid\'s own idea', async () => {
    const { requestId } = await request('s1', 2);
    expect(requestId).toBe('s1_2');
    const r = await db.doc('families/fam1/activityRequests/s1_2').get();
    expect(r.data()).toMatchObject({
      kidId: 'k1', searchId: 's1', index: 2, idea: idea(2), status: 'pending',
      decidedBy: null, decidedAt: null, activityId: null,
    });
    expect(r.get('createdAt')).toBeInstanceOf(Timestamp);
    const usage = await db.doc('families/fam1/ideaUsage/k1_2026-12-15').get();
    expect(usage.get('requests')).toBe(1);
  });

  it('keeps the searches count on the same usage doc', async () => {
    await db.doc('families/fam1/ideaUsage/k1_2026-12-15').set({ searches: 4 });
    await request('s1', 0);
    const usage = await db.doc('families/fam1/ideaUsage/k1_2026-12-15').get();
    expect(usage.data()).toEqual({ searches: 4, requests: 1 });
  });

  it('refuses the same idea twice', async () => {
    await request('s1', 1);
    expect(await code(request('s1', 1))).toMatch(/^already-exists/);
  });

  it('refuses a declined idea from the same search', async () => {
    await request('s1', 1);
    await decide('s1_1', 'decline');
    expect(await code(request('s1', 1))).toMatch(/^already-exists/);
  });

  it('refuses another kid\'s search', async () => {
    expect(await code(request('sk2', 0))).toMatch(/^permission-denied/);
  });

  it('refuses a parent caller', async () => {
    expect(await code(request('s1', 0, parentAuth))).toMatch(/^permission-denied/);
  });

  it('refuses a missing search', async () => {
    expect(await code(request('nope', 0))).toMatch(/^not-found/);
  });

  it('refuses an index out of range or not an integer', async () => {
    expect(await code(request('s1', 7))).toMatch(/^invalid-argument/);
    expect(await code(request('s1', -1))).toMatch(/^invalid-argument/);
    expect(await code(request('s1', 1.5))).toMatch(/^invalid-argument/);
    expect(await code(requestActivityCore(db, kidAuth, { familyId: 'fam1', searchId: 's1', index: '1' }, now)))
      .toMatch(/^invalid-argument/);
  });

  it('refuses a 4th pending request', async () => {
    await request('s1', 0);
    await request('s1', 1);
    await request('s1', 2);
    expect(await code(request('s1', 3))).toBe('resource-exhausted:pending-limit');
    // another kid's pending requests are not counted
    expect(await code(request('sk2', 0, kid2Auth))).toBe('ok');
  });

  it('refuses an idea already waiting from a sibling, in either language', async () => {
    await request('s1', 0);
    expect(await code(request('sk2same', 0, kid2Auth))).toBe('already-exists:already-pending');
    expect((await db.doc('families/fam1/activityRequests/sk2same_0').get()).exists).toBe(false);
    // once decided, it may be asked for again
    await decide('s1_0', 'decline');
    expect(await code(request('sk2same', 0, kid2Auth))).toBe('ok');
  });

  it('refuses the same idea from another of the kid\'s own searches while it waits', async () => {
    await request('s1', 1);
    expect(await code(request('s2', 1))).toBe('already-exists:already-pending');
  });

  it('lets only 3 of 4 concurrent requests through', async () => {
    const results = await Promise.all([0, 1, 2, 3].map((i) => code(request('s1', i))));
    expect(results.filter((r) => r === 'ok')).toHaveLength(3);
    expect(results.filter((r) => r.startsWith('resource-exhausted'))).toHaveLength(1);
    expect((await db.collection('families/fam1/activityRequests').where('kidId', '==', 'k1').get()).size).toBe(3);
  });

  it('refuses a 4th request of the day even when earlier ones were decided', async () => {
    await request('s1', 0);
    await request('s1', 1);
    await request('s1', 2);
    await decide('s1_0', 'decline');
    expect(await code(request('s2', 0))).toBe('resource-exhausted:daily-limit');
    expect((await db.doc('families/fam1/activityRequests/s2_0').get()).exists).toBe(false);
  });
});

describe('decideActivityRequestCore', () => {
  beforeEach(async () => { await request('s1', 1); });

  it('approves with only a price: model texts in both languages, the parent\'s price', async () => {
    const { activityId } = await decide('s1_1', 'approve', { price: 900000 });
    expect(activityId).toBeTruthy();
    const act = await db.doc(`families/fam1/activities/${activityId}`).get();
    const data = act.data()!;
    expect(Object.keys(data).sort()).toEqual(['active', 'category', 'createdAt', 'createdBy', 'descriptionEn',
      'descriptionEs', 'icon', 'repeatable', 'suggestedPrice', 'titleEn', 'titleEs']);
    expect(data).toMatchObject({
      titleEs: 'Idea número 1', titleEn: 'Idea number 1',
      descriptionEs: 'Algo bonito 1.', descriptionEn: 'Something nice 1.',
      category: 'learn', icon: 'book', suggestedPrice: 900000,
      active: true, repeatable: true, createdBy: 'p1',
    });
    expect(data.createdAt).toBeInstanceOf(Timestamp);
    const r = await db.doc('families/fam1/activityRequests/s1_1').get();
    expect(r.get('status')).toBe('approved');
    expect(r.get('decidedBy')).toBe('p1');
    expect(r.get('decidedAt')).toBeInstanceOf(Timestamp);
    expect(r.get('activityId')).toBe(activityId);
  });

  it('writes an edited title or description to both languages', async () => {
    const { activityId } = await decide('s1_1', 'approve', {
      title: '  Dibuja  ', description: 'Un dibujo grande', category: 'ideas', icon: 'paint',
    });
    const data = (await db.doc(`families/fam1/activities/${activityId}`).get()).data()!;
    expect(data.titleEs).toBe('Dibuja');
    expect(data.titleEn).toBe('Dibuja');
    expect(data.descriptionEs).toBe('Un dibujo grande');
    expect(data.descriptionEn).toBe('Un dibujo grande');
    expect(data.category).toBe('ideas');
    expect(data.icon).toBe('paint');
    expect(data.suggestedPrice).toBe(5000);
  });

  it('keeps model texts when an edit is blank', async () => {
    const { activityId } = await decide('s1_1', 'approve', { title: '   ' });
    const data = (await db.doc(`families/fam1/activities/${activityId}`).get()).data()!;
    expect([data.titleEs, data.titleEn]).toEqual(['Idea número 1', 'Idea number 1']);
  });

  it('lets only the first of two concurrent approvals win', async () => {
    const results = await Promise.all([
      code(decide('s1_1', 'approve', { price: 7000 })),
      code(decide('s1_1', 'approve', { price: 8000 }, parent2Auth)),
    ]);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r === 'failed-precondition:already-decided')).toHaveLength(1);
    expect(await activities()).toHaveLength(1);
  });

  it('declines without creating an activity', async () => {
    expect(await decide('s1_1', 'decline')).toEqual({ activityId: null });
    expect(await activities()).toHaveLength(0);
    const r = await db.doc('families/fam1/activityRequests/s1_1').get();
    expect(r.get('status')).toBe('declined');
    expect(r.get('decidedBy')).toBe('p1');
    expect(r.get('decidedAt')).toBeInstanceOf(Timestamp);
    expect(r.get('activityId')).toBeNull();
    expect(await code(decide('s1_1', 'approve'))).toBe('failed-precondition:already-decided');
  });

  it('refuses a kid caller', async () => {
    expect(await code(decide('s1_1', 'approve', undefined, kidAuth))).toMatch(/^permission-denied/);
  });

  it('refuses a missing request', async () => {
    expect(await code(decide('s9_0', 'approve'))).toMatch(/^not-found/);
  });

  it('refuses bad edits and leaves the request pending', async () => {
    for (const edits of [
      { price: 0 }, { price: 1.5 }, { price: 2 ** 53 }, { price: 1e20 }, { price: '5000' }, { category: 'money' }, { icon: 'rocket' },
      { title: 'x'.repeat(81) }, { description: 'x'.repeat(501) }, { title: 5 }, 'nope',
    ]) {
      expect(await code(decide('s1_1', 'approve', edits))).toMatch(/^invalid-argument/);
    }
    expect(await code(decide('s1_1', 'maybe'))).toMatch(/^invalid-argument/);
    expect(await activities()).toHaveLength(0);
    expect((await db.doc('families/fam1/activityRequests/s1_1').get()).get('status')).toBe('pending');
  });
});
