import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { HELPER_CONSENT_VERSION, HELPER_DAILY_SESSIONS, HELPER_SESSION_SECONDS } from '@money-kids/shared';
import { startHelperSessionCore, type HelperDeps } from './helperSession.js';

let db: Firestore;
const kidAuth = { uid: 'kid_fam1_k1', token: { role: 'kid', familyId: 'fam1', kidId: 'k1' } } as never;
const parentAuth = { uid: 'p1', token: {} } as never;
const otherFamilyKid = { uid: 'kid_fam2_k9', token: { role: 'kid', familyId: 'fam2', kidId: 'k9' } } as never;
const NOW = new Date('2026-12-15T15:00:00Z');
const req = { familyId: 'fam1', activityId: 'a1', lang: 'es' as const };

function makeDeps(): HelperDeps & { mint: ReturnType<typeof vi.fn> } {
  return {
    mint: vi.fn(async () => ({ value: 'ek_1', expiresAt: 1 })),
    now: () => NOW,
  };
}

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

async function seed(kid: Record<string, unknown> = {}, activity: Record<string, unknown> = {}) {
  await db.recursiveDelete(db.collection('families').doc('fam1'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP', createdBy: 'p1' });
  await db.doc('families/fam1/members/p1').set({ role: 'parent', displayName: 'Leo' });
  await db.doc('families/fam1/kids/k1').set({
    name: 'Mia', birthYear: 2016, helperEnabled: true,
    helperConsent: { byUid: 'p1', at: new Date(), textVersion: HELPER_CONSENT_VERSION }, ...kid,
  });
  await db.doc('families/fam1/activities/a1').set({
    titleEs: 'Ahorrar un poco', titleEn: 'Save a little',
    descriptionEs: 'Guarda algo cada semana', descriptionEn: 'Put some away each week',
    category: 'learn', active: true, ...activity,
  });
}

beforeEach(async () => { await seed(); });

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => `${e.code}:${e.message}`);

describe('startHelperSessionCore', () => {
  it('refuses a parent caller', async () => {
    expect(await code(startHelperSessionCore(db, parentAuth, req, makeDeps()))).toMatch(/^permission-denied/);
  });

  it('refuses a kid of another family', async () => {
    expect(await code(startHelperSessionCore(db, otherFamilyKid, req, makeDeps()))).toMatch(/^permission-denied/);
  });

  it('refuses when helperEnabled is false', async () => {
    await seed({ helperEnabled: false });
    const deps = makeDeps();
    expect(await code(startHelperSessionCore(db, kidAuth, req, deps))).toBe('failed-precondition:helper-off');
    expect(deps.mint).not.toHaveBeenCalled();
  });

  it('refuses when consent textVersion is old', async () => {
    await seed({ helperConsent: { byUid: 'p1', at: new Date(), textVersion: HELPER_CONSENT_VERSION - 1 } });
    expect(await code(startHelperSessionCore(db, kidAuth, req, makeDeps()))).toBe('failed-precondition:helper-off');
  });

  it('refuses an inactive activity', async () => {
    await seed({}, { active: false });
    expect(await code(startHelperSessionCore(db, kidAuth, req, makeDeps()))).toBe('failed-precondition:activity-inactive');
  });

  it('creates the session doc with endsBy = now + 300 s and activityTitle in the requested language', async () => {
    const out = await startHelperSessionCore(db, kidAuth, { ...req, lang: 'en' }, makeDeps());
    expect(out).toMatchObject({ clientSecret: 'ek_1', expiresAt: 1 });
    const s = await db.doc(`families/fam1/helperSessions/${out.sessionId}`).get();
    expect(Object.keys(s.data()!).sort()).toEqual([
      'activityId', 'activityTitle', 'ageMode', 'endsBy', 'flagReasons', 'flagged',
      'invoiceId', 'kidId', 'lang', 'seenByParentAt', 'startedAt',
    ]);
    expect(s.get('activityTitle')).toBe('Save a little');
    expect(s.get('lang')).toBe('en');
    expect(s.get('kidId')).toBe('k1');
    expect(s.get('activityId')).toBe('a1');
    expect(s.get('ageMode')).toBe('8-12');
    expect(s.get('startedAt').toMillis()).toBe(NOW.getTime());
    expect(s.get('endsBy').toMillis()).toBe(NOW.getTime() + 300_000);
    expect(s.get('invoiceId')).toBeNull();
    expect(s.get('flagged')).toBe(false);
    expect(s.get('flagReasons')).toEqual([]);
    expect(s.get('seenByParentAt')).toBeNull();
  });

  it("the instructions passed to mint contain the activity title and not the kid name 'Mia'", async () => {
    const deps = makeDeps();
    await startHelperSessionCore(db, kidAuth, req, deps);
    expect(deps.mint).toHaveBeenCalledTimes(1);
    const [session, ttl] = deps.mint.mock.calls[0]!;
    expect(ttl).toBe(600);
    const text = JSON.stringify(session);
    expect(text).toContain('Ahorrar un poco');
    expect(text).not.toContain('Mia');
  });

  it('the 5th session on the same Bogota day (20 minutes used) is refused with daily-limit; the next Bogota day is allowed', async () => {
    const deps = makeDeps();
    for (let i = 0; i < 4; i++) await startHelperSessionCore(db, kidAuth, req, deps);
    expect(await code(startHelperSessionCore(db, kidAuth, req, deps))).toBe('resource-exhausted:daily-limit');
    const next = { mint: deps.mint, now: () => new Date('2026-12-16T15:00:00Z') };
    expect(await code(startHelperSessionCore(db, kidAuth, req, next))).toBe('ok');
    const sessions = await db.collection('families/fam1/helperSessions').get();
    expect(sessions.size).toBe(5); // 4 today + 1 tomorrow; the refused one wrote nothing
  });

  it('starts sent at the same moment never pass the daily limit', async () => {
    const deps = makeDeps();
    const results = await Promise.all(
      Array.from({ length: HELPER_DAILY_SESSIONS + 3 }, () => code(startHelperSessionCore(db, kidAuth, req, deps))),
    );
    expect(results.filter((r) => r === 'ok')).toHaveLength(HELPER_DAILY_SESSIONS);
    expect(results.filter((r) => r === 'resource-exhausted:daily-limit')).toHaveLength(3);
    // a refused start writes no session and never asks OpenAI for a pass
    expect((await db.collection('families/fam1/helperSessions').get()).size).toBe(HELPER_DAILY_SESSIONS);
    expect(deps.mint).toHaveBeenCalledTimes(HELPER_DAILY_SESSIONS);
    expect((await db.doc('families/fam1/helperUsage/k1_2026-12-15').get()).get('count')).toBe(HELPER_DAILY_SESSIONS);
  }, 30_000);

  it('books exactly 20 minutes a day: the start that reaches it is allowed, the next is not', async () => {
    const deps = makeDeps();
    const booked = async () => (await db.collection('families/fam1/helperSessions').get()).docs
      .reduce((ms, d) => ms + d.get('endsBy').toMillis() - d.get('startedAt').toMillis(), 0) / 60_000;
    for (let i = 0; i < HELPER_DAILY_SESSIONS - 1; i++) await startHelperSessionCore(db, kidAuth, req, deps);
    expect(await booked()).toBe(20 - HELPER_SESSION_SECONDS / 60);
    expect(await code(startHelperSessionCore(db, kidAuth, req, deps))).toBe('ok');
    expect(await booked()).toBe(20);
    expect(await code(startHelperSessionCore(db, kidAuth, req, deps))).toBe('resource-exhausted:daily-limit');
    expect(await booked()).toBe(20);
  });

  it('the day turns over exactly at midnight in Bogota (05:00 UTC)', async () => {
    const at = (iso: string) => ({ ...makeDeps(), now: () => new Date(iso) });
    const lastMoment = at('2026-12-16T04:59:59.999Z');
    for (let i = 0; i < HELPER_DAILY_SESSIONS; i++) await startHelperSessionCore(db, kidAuth, req, lastMoment);
    expect(await code(startHelperSessionCore(db, kidAuth, req, lastMoment))).toBe('resource-exhausted:daily-limit');
    expect(await code(startHelperSessionCore(db, kidAuth, req, at('2026-12-16T05:00:00.000Z')))).toBe('ok');
  });

  it('mint failure throws unavailable and keeps the session', async () => {
    const deps = makeDeps();
    deps.mint.mockRejectedValueOnce(new Error('openai down'));
    expect(await code(startHelperSessionCore(db, kidAuth, req, deps))).toBe('unavailable:helper-unavailable');
    expect((await db.collection('families/fam1/helperSessions').get()).size).toBe(1);
    const usage = await db.doc('families/fam1/helperUsage/k1_2026-12-15').get();
    expect(usage.get('count')).toBe(1);
  });
});
