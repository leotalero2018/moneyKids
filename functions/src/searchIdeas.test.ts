import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
import { IDEAS_CONSENT_VERSION, STARTER_CATALOG, normalizeTitle } from '@money-kids/shared';
import { searchIdeasCore, emulatorIdeasDeps, type IdeasDeps } from './searchIdeas.js';
import type { IdeasPromptInput } from './ideasPrompt.js';

let db: Firestore;
const kidAuth = { uid: 'kid_fam1_k1', token: { role: 'kid', familyId: 'fam1', kidId: 'k1' } } as never;
const parentAuth = { uid: 'p1', token: {} } as never;
const otherFamilyKid = { uid: 'kid_fam2_k9', token: { role: 'kid', familyId: 'fam2', kidId: 'k9' } } as never;
// 10:00 in Bogota on 2026-12-15
const NOW = new Date('2026-12-15T15:00:00Z');
const DAY = '2026-12-15';
const req = { familyId: 'fam1', topic: 'dinosaurios', category: null, lang: 'es' as const };

const idea = (n: number, over: Record<string, unknown> = {}) => ({
  titleEs: `Idea número ${n}`, titleEn: `Idea number ${n}`,
  descriptionEs: 'Algo bonito para hacer en casa.', descriptionEn: 'Something nice to do at home.',
  category: 'learn', icon: 'book', priceMajor: 5000, ...over,
});

type Deps = IdeasDeps & { generate: ReturnType<typeof vi.fn>; moderate: ReturnType<typeof vi.fn> };
function makeDeps(ideas: unknown[] = [idea(1), idea(2), idea(3), idea(4)], now = NOW): Deps {
  return {
    generate: vi.fn(async () => ideas),
    moderate: vi.fn(async (texts: string[]) => texts.map(() => false)),
    now: () => now,
  };
}

beforeAll(() => {
  process.env.GCLOUD_PROJECT = 'money-kids-test';
  if (getApps().length === 0) initializeApp({ projectId: 'money-kids-test' });
  db = getFirestore();
});

const consent = () => ({ byUid: 'p1', at: new Date(), textVersion: IDEAS_CONSENT_VERSION });

async function seed(opts: { kid?: Record<string, unknown>; family?: Record<string, unknown>; noActivities?: boolean } = {}) {
  await db.recursiveDelete(db.collection('families').doc('fam1'));
  await db.doc('families/fam1').set({ name: 'T', language: 'es', currency: 'COP', createdBy: 'p1', ...opts.family });
  await db.doc('families/fam1/members/p1').set({ role: 'parent', displayName: 'Luna' });
  await db.doc('families/fam1/members/p2').set({ role: 'parent', displayName: 'Andrés de la Torre' });
  await db.doc('families/fam1/kids/k1').set({
    name: 'Mia', birthYear: 2016, ideasEnabled: true, ideasConsent: consent(), ...opts.kid,
  });
  await db.doc('families/fam1/kids/k2').set({ name: 'tomás', birthYear: 2019 });
  if (opts.noActivities) return;
  const act = (id: string, a: Record<string, unknown>) => db.doc(`families/fam1/activities/${id}`).set({
    descriptionEs: 'Una actividad', descriptionEn: 'An activity', repeatable: true, active: true,
    createdBy: 'p1', icon: 'star', ...a,
  });
  await act('a1', { titleEs: 'Pasear a Luna con Mia', titleEn: 'Walk with Luna and Mia', category: 'help', suggestedPrice: 3000,
    descriptionEs: 'Mia acompaña a Andrés y a Tomás al parque', descriptionEn: 'Mia goes with Andrés' });
  await act('a2', { titleEs: 'Leer un cuento', titleEn: 'Read a story', category: 'learn', suggestedPrice: 8000 });
  await act('a3', { titleEs: 'Ordenar el cuarto', titleEn: 'Tidy the room', category: 'help', suggestedPrice: 5000 });
  // inactive: not in the prompt, not in the price range
  await act('a4', { titleEs: 'Lavar el carro', titleEn: 'Wash the car', category: 'help', suggestedPrice: 900000, active: false });
}

beforeEach(async () => { await seed(); });

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => `${e.code}:${e.message}`);
const usage = async (day = DAY) => (await db.doc(`families/fam1/ideaUsage/k1_${day}`).get());
const catalogTitles = new Set(STARTER_CATALOG.map((e) => e.titleEs));

describe('searchIdeasCore: who and what', () => {
  it('refuses a parent caller', async () => {
    expect(await code(searchIdeasCore(db, parentAuth, req, makeDeps()))).toMatch(/^permission-denied/);
  });

  it('refuses a kid of another family', async () => {
    expect(await code(searchIdeasCore(db, otherFamilyKid, req, makeDeps()))).toMatch(/^permission-denied/);
  });

  it('refuses a topic over 60 characters, a bad pillar and a bad lang', async () => {
    expect(await code(searchIdeasCore(db, kidAuth, { ...req, topic: 'x'.repeat(61) }, makeDeps()))).toMatch(/^invalid-argument/);
    expect(await code(searchIdeasCore(db, kidAuth, { ...req, category: 'money' }, makeDeps()))).toMatch(/^invalid-argument/);
    expect(await code(searchIdeasCore(db, kidAuth, { ...req, lang: 'fr' }, makeDeps()))).toMatch(/^invalid-argument/);
  });
});

describe('searchIdeasCore: consent and quota', () => {
  it('ideas off → catalog ideas only, never OpenAI, no quota spent', async () => {
    await seed({ kid: { ideasEnabled: false } });
    const deps = makeDeps();
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out.source).toBe('catalog');
    expect(out.reason).toBe('off');
    expect(out.ideas.length).toBeGreaterThanOrEqual(3);
    for (const i of out.ideas) expect(catalogTitles.has(i.titleEs)).toBe(true);
    expect(deps.generate).not.toHaveBeenCalled();
    expect(deps.moderate).not.toHaveBeenCalled();
    expect((await usage()).exists).toBe(false);
  });

  it('stale consent → off as well', async () => {
    await seed({ kid: { ideasConsent: { ...consent(), textVersion: IDEAS_CONSENT_VERSION - 1 } } });
    const deps = makeDeps();
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out).toMatchObject({ source: 'catalog', reason: 'off' });
    expect(deps.generate).not.toHaveBeenCalled();
    expect((await usage()).exists).toBe(false);
  });

  it('counts each AI search; the 10th is allowed, the 11th falls back with limit', async () => {
    await db.doc(`families/fam1/ideaUsage/k1_${DAY}`).set({ searches: 9, requests: 2 });
    const tenth = await searchIdeasCore(db, kidAuth, req, makeDeps());
    expect(tenth.source).toBe('ai');
    expect((await usage()).data()).toEqual({ searches: 10, requests: 2 });

    const deps = makeDeps();
    const eleventh = await searchIdeasCore(db, kidAuth, req, deps);
    expect(eleventh).toMatchObject({ source: 'catalog', reason: 'limit' });
    expect(eleventh.ideas.length).toBeGreaterThan(0);
    expect(deps.generate).not.toHaveBeenCalled();
    expect((await usage()).get('searches')).toBe(10);
  });

  it('the next Bogota day starts a fresh count', async () => {
    await db.doc(`families/fam1/ideaUsage/k1_${DAY}`).set({ searches: 10 });
    // 00:30 in Bogota on the 16th (05:30 UTC)
    const out = await searchIdeasCore(db, kidAuth, req, makeDeps(undefined, new Date('2026-12-16T05:30:00Z')));
    expect(out.source).toBe('ai');
    expect((await usage('2026-12-16')).get('searches')).toBe(1);
  });

  it('a flagged topic → no ideas, reason topic, and it still counts', async () => {
    const deps = makeDeps();
    deps.moderate.mockImplementation(async (texts: string[]) => texts.map(() => true));
    const out = await searchIdeasCore(db, kidAuth, { ...req, topic: 'algo feo' }, deps);
    expect(out).toMatchObject({ source: 'ai', reason: 'topic', ideas: [] });
    expect(deps.generate).not.toHaveBeenCalled();
    expect((await usage()).get('searches')).toBe(1);
    const s = await db.doc(`families/fam1/ideaSearches/${out.searchId}`).get();
    expect(s.get('ideas')).toEqual([]);
  });

  it('OpenAI failing → catalog with unavailable, quota already counted', async () => {
    const deps = makeDeps();
    deps.generate.mockRejectedValue(new Error('openai 500'));
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out).toMatchObject({ source: 'catalog', reason: 'unavailable' });
    expect(out.ideas.length).toBeGreaterThanOrEqual(3);
    expect((await usage()).get('searches')).toBe(1);
  });

  it('moderation failing → catalog with unavailable', async () => {
    const deps = makeDeps();
    deps.moderate.mockRejectedValue(new Error('openai 429'));
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out).toMatchObject({ source: 'catalog', reason: 'unavailable' });
    expect(deps.generate).not.toHaveBeenCalled();
  });
});

describe('searchIdeasCore: fallback log', () => {
  const warnCalls = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.filter((c) => c[0] === 'searchIdeas fallback');

  it('logs the stage and the HTTP status of a failed generate, never the topic', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const deps = makeDeps();
      deps.generate.mockRejectedValue(new Error('openai 429'));
      await searchIdeasCore(db, kidAuth, req, deps);
      expect(warnCalls(warn)).toEqual([['searchIdeas fallback', { stage: 'generate', status: 429 }]]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('dinosaurios');
    } finally {
      warn.mockRestore();
    }
  });

  it('logs a timed-out topic check as timeout', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const deps = makeDeps();
      deps.moderate.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
      await searchIdeasCore(db, kidAuth, req, deps);
      expect(warnCalls(warn)).toEqual([['searchIdeas fallback', { stage: 'moderate-topic', status: 'timeout' }]]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('dinosaurios');
    } finally {
      warn.mockRestore();
    }
  });

  it('logs any other failure of the ideas check as error, without its message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const deps = makeDeps();
      deps.moderate
        .mockResolvedValueOnce([false])
        .mockRejectedValueOnce(new Error('boom dinosaurios Idea número 1'));
      const out = await searchIdeasCore(db, kidAuth, req, deps);
      expect(out.reason).toBe('unavailable');
      expect(warnCalls(warn)).toEqual([['searchIdeas fallback', { stage: 'moderate-ideas', status: 'error' }]]);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain('dinosaurios');
      expect(logged).not.toContain('Idea número');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('searchIdeasCore: the ideas', () => {
  it('drops junk and duplicates, then fills from the catalog to 3', async () => {
    await db.doc('families/fam1/activityRequests/r1').set({
      kidId: 'k2', searchId: 's0', index: 0, status: 'pending',
      idea: {
        titleEs: 'Regar las plantas', titleEn: 'Water the plants', descriptionEs: 'd', descriptionEn: 'd',
        category: 'help', icon: 'plant', suggestedPrice: 3000,
      },
    });
    const deps = makeDeps([
      idea(1),
      idea(2, { icon: 'rocket' }),
      idea(3, { titleEs: 'x'.repeat(200) }),
      idea(4, { priceMajor: 0 }),
      idea(5, { titleEs: '¡Leer un CUENTO!' }), // an active activity
      idea(6, { titleEn: 'water the plants' }), // a pending request
      idea(7, { priceMajor: Number.NaN }),
      idea(1, { titleEn: 'Another' }), // same Spanish title as idea 1
    ]);
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out.source).toBe('ai');
    expect(out.reason).toBeUndefined();
    expect(out.ideas).toHaveLength(3);
    expect(out.ideas[0]!.titleEs).toBe('Idea número 1');
    for (const i of out.ideas.slice(1)) expect(catalogTitles.has(i.titleEs)).toBe(true);
    const family = new Set(['Leer un cuento', 'Ordenar el cuarto', 'Pasear a Luna con Mia', 'Lavar el carro', 'Regar las plantas']
      .map(normalizeTitle));
    for (const i of out.ideas) expect(family.has(normalizeTitle(i.titleEs))).toBe(false);
  });

  it('drops ideas whose text moderation flags', async () => {
    const deps = makeDeps([idea(1), idea(2, { descriptionEn: 'bad words' }), idea(3), idea(4)]);
    deps.moderate.mockImplementation(async (texts: string[]) => texts.map((t) => t.includes('bad words')));
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out.ideas.map((i) => i.titleEs)).toEqual(['Idea número 1', 'Idea número 3', 'Idea número 4']);
    expect(out.source).toBe('ai');
  });

  it('no AI idea survives → source catalog', async () => {
    const out = await searchIdeasCore(db, kidAuth, req, makeDeps([idea(1, { icon: 'nope' })]));
    expect(out.source).toBe('catalog');
    expect(out.reason).toBeUndefined();
    expect(out.ideas.length).toBeGreaterThanOrEqual(3);
  });

  it('catalog filling takes the requested pillar first, then other pillars, to 3', async () => {
    await seed({ noActivities: true });
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'courage' }, makeDeps([]));
    expect(out.source).toBe('catalog');
    expect(out.ideas).toHaveLength(3);
    expect(out.ideas.slice(0, 2).map((i) => i.category)).toEqual(['courage', 'courage']);
    expect(out.ideas[2]!.category).not.toBe('courage');
  });

  it('a pillar fallback (ideas off) also starts with that pillar and reaches 3', async () => {
    await seed({ kid: { ideasEnabled: false }, noActivities: true });
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'help' }, makeDeps());
    expect(out.reason).toBe('off');
    expect(out.ideas.length).toBeGreaterThanOrEqual(3);
    expect(out.ideas.slice(0, 2).map((i) => i.category)).toEqual(['help', 'help']);
  });

  it('a family that owns all 8 starters gets 0 fallback ideas, without error', async () => {
    await seed({ kid: { ideasEnabled: false }, noActivities: true });
    for (const [n, e] of STARTER_CATALOG.entries()) {
      await db.doc(`families/fam1/activities/s${n}`).set({
        titleEs: e.titleEs, titleEn: e.titleEn, descriptionEs: e.descriptionEs, descriptionEn: e.descriptionEn,
        category: e.category, icon: e.icon, suggestedPrice: 5000, repeatable: true, active: true, createdBy: 'p1',
      });
    }
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'learn' }, makeDeps());
    expect(out).toMatchObject({ source: 'catalog', reason: 'off', ideas: [] });
    const s = await db.doc(`families/fam1/ideaSearches/${out.searchId}`).get();
    expect(s.get('ideas')).toEqual([]);
  });

  it('a picked pillar drops AI ideas of other pillars and fills from that pillar', async () => {
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'learn' }, makeDeps([
      idea(1), idea(2, { category: 'help', icon: 'broom' }), idea(3), idea(4, { category: 'courage', icon: 'lion' }),
    ]));
    expect(out.source).toBe('ai');
    expect(out.ideas.map((i) => i.titleEs)).toEqual(['Idea número 1', 'Idea número 3', expect.any(String)]);
    expect(catalogTitles.has(out.ideas[2]!.titleEs)).toBe(true);
    for (const i of out.ideas) expect(i.category).toBe('learn');
  });

  it('without a pillar every AI idea is kept', async () => {
    const out = await searchIdeasCore(db, kidAuth, req, makeDeps([
      idea(1), idea(2, { category: 'help', icon: 'broom' }), idea(3),
    ]));
    expect(out.ideas.map((i) => i.titleEs)).toEqual(['Idea número 1', 'Idea número 2', 'Idea número 3']);
  });

  it('clamps and rounds prices to the family range (COP 3.000–8.000)', async () => {
    const deps = makeDeps([
      idea(1, { priceMajor: 100000 }), idea(2, { priceMajor: 4300 }), idea(3, { priceMajor: 10 }),
      idea(4, { priceMajor: 7900 }),
    ]);
    const out = await searchIdeasCore(db, kidAuth, req, deps);
    expect(out.ideas.map((i) => i.suggestedPrice)).toEqual([8000, 4500, 3000, 8000]);
  });

  it('converts major to minor for a two-decimal currency, never above the max', async () => {
    await seed({ family: { currency: 'USD' }, noActivities: true });
    await db.doc('families/fam1/activities/a1').set({
      titleEs: 'Uno', titleEn: 'One', descriptionEs: 'd', descriptionEn: 'd', category: 'learn',
      suggestedPrice: 300, active: true, repeatable: true, createdBy: 'p1', icon: 'book',
    });
    await db.doc('families/fam1/activities/a2').set({
      titleEs: 'Dos', titleEn: 'Two', descriptionEs: 'd', descriptionEn: 'd', category: 'help',
      suggestedPrice: 450, active: true, repeatable: true, createdBy: 'p1', icon: 'broom',
    });
    const out = await searchIdeasCore(db, kidAuth, req, makeDeps([
      idea(1, { priceMajor: 3.6 }), idea(2, { priceMajor: 4.6 }), idea(3, { priceMajor: 1 }),
    ]));
    expect(out.ideas.map((i) => i.suggestedPrice)).toEqual([400, 400, 300]);
  });

  it('never sends kid or parent names to OpenAI', async () => {
    const deps = makeDeps();
    await searchIdeasCore(db, kidAuth, { ...req, topic: 'juegos con Mia y Tomás' }, deps);
    const input = deps.generate.mock.calls[0]![0] as IdeasPromptInput;
    const text = JSON.stringify(input);
    for (const name of ['Mia', 'Luna', 'Andrés', 'Torre', 'Tomás', 'tomás']) expect(text).not.toContain(name);
    for (const id of ['fam1', 'k1', 'p1', '2016']) expect(text).not.toContain(id);
    const walk = input.activities.find((a) => a.category === 'help' && a.priceMajor === 3000)!;
    expect(walk.title).toBe('Pasear a mamá o papá con el niño');
    expect(walk.description).toBe('el niño acompaña a mamá o papá y a el niño al parque');
    expect(input.topic).toBe('juegos con el niño y el niño');
    expect(deps.moderate.mock.calls[0]![0]).toEqual(['juegos con el niño y el niño']);
    expect(input).toMatchObject({ lang: 'es', currency: 'COP', ageMode: '8-12', category: null });
    expect(input.activities).toHaveLength(3); // the inactive one is left out
    expect(input.price).toMatchObject({ min: 3000, max: 8000 });
  });

  it('a parent whose display name is an email is redacted by the part before the @', async () => {
    await db.doc('families/fam1/members/p3').set({ role: 'parent', displayName: 'carolina.rios@example.com' });
    const deps = makeDeps();
    await searchIdeasCore(db, kidAuth, { ...req, topic: 'jugar con Carolina y Rios' }, deps);
    const input = deps.generate.mock.calls[0]![0] as IdeasPromptInput;
    expect(input.topic).toBe('jugar con mamá o papá y mamá o papá');
    expect(JSON.stringify(input).toLowerCase()).not.toContain('carolina');
  });

  it('a one-letter name (an email like a@x.com) does not erase that letter from the topic', async () => {
    await db.doc('families/fam1/members/p3').set({ role: 'parent', displayName: 'a@example.com' });
    const deps = makeDeps();
    await searchIdeasCore(db, kidAuth, { ...req, topic: 'jugar a la pelota' }, deps);
    expect((deps.generate.mock.calls[0]![0] as IdeasPromptInput).topic).toBe('jugar a la pelota');
  });

  it('uses English replacements for an English family', async () => {
    await seed({ family: { language: 'en' } });
    const deps = makeDeps();
    await searchIdeasCore(db, kidAuth, { ...req, lang: 'en' }, deps);
    const input = deps.generate.mock.calls[0]![0] as IdeasPromptInput;
    expect(input.lang).toBe('en');
    expect(input.activities.find((a) => a.priceMajor === 3000)!.title).toBe('Walk with mom or dad and the kid');
  });

  it('writes the search doc with exactly what it returned', async () => {
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'learn', topic: '  dinosaurios  ' }, makeDeps());
    const s = await db.doc(`families/fam1/ideaSearches/${out.searchId}`).get();
    expect(Object.keys(s.data()!).sort())
      .toEqual(['category', 'createdAt', 'expiresAt', 'ideas', 'kidId', 'source', 'topic']);
    // deleted by the TTL policy 30 days later, with the kid's topic
    expect(s.get('expiresAt').toMillis()).toBe(NOW.getTime() + 30 * 24 * 60 * 60_000);
    expect(s.get('ideas')).toEqual(out.ideas);
    expect(s.get('kidId')).toBe('k1');
    expect(s.get('topic')).toBe('dinosaurios');
    expect(s.get('category')).toBe('learn');
    expect(s.get('source')).toBe('ai');
    expect(s.get('createdAt').toMillis()).toBe(NOW.getTime());
    expect(out.ideas).toHaveLength(4);
  });

  it('writes the search doc for a fallback search too', async () => {
    await seed({ kid: { ideasEnabled: false } });
    const out = await searchIdeasCore(db, kidAuth, req, makeDeps());
    const s = await db.doc(`families/fam1/ideaSearches/${out.searchId}`).get();
    expect(s.get('source')).toBe('catalog');
    expect(s.get('ideas')).toEqual(out.ideas);
  });
});

describe('emulatorIdeasDeps', () => {
  it('returns 4 valid ideas of the requested pillar and flags only "bloquear" topics', async () => {
    const deps = emulatorIdeasDeps();
    const raw = await deps.generate({ topic: '', category: 'ideas', currency: 'COP', price: { median: 5000 } } as IdeasPromptInput);
    expect(raw).toHaveLength(4);
    for (const r of raw as { category: string }[]) expect(r.category).toBe('ideas');
    expect(await deps.moderate(['quiero bloquear esto', 'dinosaurios'])).toEqual([true, false]);
    const out = await searchIdeasCore(db, kidAuth, { ...req, category: 'ideas' }, deps);
    expect(out.source).toBe('ai');
    expect(out.ideas).toHaveLength(4);
  });

  it('fails the model for a "fallar" topic, so the search falls back as unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const out = await searchIdeasCore(db, kidAuth, { ...req, topic: 'quiero fallar' }, emulatorIdeasDeps());
      expect(out).toMatchObject({ source: 'catalog', reason: 'unavailable' });
    } finally {
      warn.mockRestore();
    }
  });
});
