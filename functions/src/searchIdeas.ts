import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import {
  IDEAS_CONSENT_VERSION, IDEAS_DAILY_SEARCHES, IDEAS_MAX, IDEAS_MIN, IDEA_TOPIC_MAX, PILLARS,
  STARTER_CATALOG, ageModeFor, bogotaDay, catalogPriceInMinor, clampAndRoundPrice, minorDigits,
  normalizeTitle, priceContext, redactNames, validateId, validateIdea,
  type ActivityIdea, type Pillar, type PriceContext,
} from '@money-kids/shared';
import { assertKidCaller, checked, type CallerAuth } from './auth.js';
import type { IdeasPromptInput } from './ideasPrompt.js';

export interface IdeasDeps {
  generate(input: IdeasPromptInput): Promise<unknown[]>;
  /** true = flagged, one entry per text */
  moderate(texts: string[]): Promise<boolean[]>;
  now(): Date;
}

export type IdeasReason = 'off' | 'limit' | 'unavailable' | 'topic';

export interface SearchIdeasResult {
  searchId: string;
  source: 'ai' | 'catalog';
  ideas: ActivityIdea[];
  reason?: IdeasReason;
}

type Lang = 'es' | 'en';

const REPLACEMENT: Record<Lang, { kid: string; parent: string }> = {
  es: { kid: 'el niño', parent: 'mamá o papá' },
  en: { kid: 'the kid', parent: 'mom or dad' },
};

/** Descriptions of the family's activities are cut to this before reaching OpenAI. */
const PROMPT_DESCRIPTION_MAX = 160;

/** Name particles never redacted on their own ("Andrés de la Torre" must not eat every "de"). */
const PARTICLES = new Set([
  'de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'da', 'das', 'do', 'dos', 'di',
  'van', 'von', 'der', 'den', 'le', 'du', 'san', 'santa',
]);

/** Each full name plus its words, longest first so a full name wins over its parts. */
function nameVariants(names: unknown[]): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    const full = raw.trim().replace(/\s+/g, ' ');
    if (full.length < 2) continue; // "a@x.com" or an initial would erase every "a"
    out.add(full);
    for (const w of full.split(' ')) {
      if (w.length >= 2 && !PARTICLES.has(w.toLowerCase())) out.add(w);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** "carolina.rios@x.com" → "carolina rios": parents who never set a name show their email. */
function parentName(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const email = /^\s*([^\s@]+)@[^\s@]+\.[^\s@]+\s*$/.exec(raw);
  if (!email) return raw;
  return email[1]!.replace(/[._+\-\d]+/g, ' ').trim();
}

/** How long a search (with the kid's topic) is kept; requests copy what they need. */
export const SEARCH_KEEP_MS = 30 * 24 * 60 * 60_000;

type FallbackStage = 'generate' | 'moderate-topic' | 'moderate-ideas';

/** Only our own error text is read ("openai 429"); a body or the kid's topic never reaches the log. */
function fallbackStatus(err: unknown): number | 'timeout' | 'error' {
  const name = (err as { name?: unknown } | null)?.name;
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  const message = (err as { message?: unknown } | null)?.message;
  const status = typeof message === 'string' ? /^openai (\d{3})$/.exec(message) : null;
  return status ? Number(status[1]) : 'error';
}

interface Activity {
  titleEs: string; titleEn: string; descriptionEs: string; descriptionEn: string;
  category: Pillar; suggestedPrice: number; active: boolean;
}

function readActivity(d: DocumentData): Activity | null {
  if (!PILLARS.includes(d.category)) return null;
  const p = d.suggestedPrice;
  if (typeof p !== 'number' || !Number.isInteger(p) || p <= 0) return null;
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    titleEs: s(d.titleEs), titleEn: s(d.titleEn), descriptionEs: s(d.descriptionEs),
    descriptionEn: s(d.descriptionEn), category: d.category, suggestedPrice: p, active: d.active === true,
  };
}

function ideaKeys(i: { titleEs: string; titleEn: string }): string[] {
  return [normalizeTitle(i.titleEs), normalizeTitle(i.titleEn)].filter(Boolean);
}

/** Model idea (priceMajor) → validated, family-priced idea, or null. */
function toIdea(raw: unknown, ctx: PriceContext, currency: string): ActivityIdea | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const major = (raw as { priceMajor?: unknown }).priceMajor;
  if (typeof major !== 'number' || !Number.isFinite(major) || major <= 0) return null;
  const minor = Math.round(major * 10 ** minorDigits(currency));
  if (!Number.isFinite(minor) || minor <= 0) return null;
  return validateIdea({ ...raw, suggestedPrice: clampAndRoundPrice(minor, ctx, currency) });
}

function moderationText(i: ActivityIdea): string {
  return [i.titleEs, i.descriptionEs, i.titleEn, i.descriptionEn].join('\n');
}

export async function searchIdeasCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: unknown,
  deps: IdeasDeps,
): Promise<SearchIdeasResult> {
  const d = (data ?? {}) as Record<string, unknown>;
  const { familyId, topic, category, lang } = checked(() => {
    const familyId = validateId(d.familyId, 'familyId');
    const raw = d.topic ?? '';
    if (typeof raw !== 'string') throw new Error('topic must be a string');
    const topic = raw.replace(/\s+/g, ' ').trim();
    if (topic.length > IDEA_TOPIC_MAX) throw new Error(`topic must be at most ${IDEA_TOPIC_MAX} characters`);
    const category = d.category ?? null;
    if (category !== null && !PILLARS.includes(category as Pillar)) throw new Error('category must be a pillar or null');
    if (d.lang !== 'es' && d.lang !== 'en') throw new Error("lang must be 'es' or 'en'");
    return { familyId, topic, category: category as Pillar | null, lang: d.lang as Lang };
  });
  const kidId = assertKidCaller(familyId, auth);
  const now = deps.now();
  const fam = db.doc(`families/${familyId}`);

  const [familySnap, kidSnap, kidsSnap, membersSnap, actsSnap, pendingSnap] = await Promise.all([
    fam.get(),
    fam.collection('kids').doc(kidId).get(),
    fam.collection('kids').get(),
    fam.collection('members').get(),
    fam.collection('activities').get(),
    fam.collection('activityRequests').where('status', '==', 'pending').get(),
  ]);
  if (!familySnap.exists) throw new HttpsError('not-found', 'family not found');
  const currency = String(familySnap.get('currency'));
  const famLang = familySnap.get('language');
  const familyLang: Lang = famLang === 'es' || famLang === 'en' ? famLang : lang;

  const activities = actsSnap.docs.map((s) => readActivity(s.data())).filter((a): a is Activity => a !== null);
  const active = activities.filter((a) => a.active);
  const ctx = priceContext(active, currency);
  // a request doc is { kidId, searchId, index, idea: ActivityIdea, status, ... }
  const pendingKeys = pendingSnap.docs.flatMap((s) => ideaKeys({
    titleEs: String(s.get('idea.titleEs') ?? ''), titleEn: String(s.get('idea.titleEn') ?? ''),
  }));
  // AI ideas must not repeat an active activity or a pending request; catalog
  // ideas also skip activities a parent switched off.
  const activeKeys = new Set([...active.flatMap(ideaKeys), ...pendingKeys]);
  const ownedKeys = new Set([...activities.flatMap(ideaKeys), ...pendingKeys]);

  // the requested pillar's entries first, then the other pillars'
  const catalogOrder = category
    ? [...STARTER_CATALOG.filter((e) => e.category === category), ...STARTER_CATALOG.filter((e) => e.category !== category)]
    : STARTER_CATALOG;

  /**
   * Catalog entries the family lacks (and nobody has pending), priced for the
   * family. Fewer than asked only when the whole catalog is used up, maybe 0.
   */
  const catalogFill = (have: ActivityIdea[], upTo: number): ActivityIdea[] => {
    const taken = new Set([...ownedKeys, ...have.flatMap(ideaKeys)]);
    const out: ActivityIdea[] = [];
    for (const e of catalogOrder) {
      if (have.length + out.length >= upTo) break;
      if (ideaKeys(e).some((k) => taken.has(k))) continue;
      const idea = validateIdea({
        titleEs: e.titleEs, titleEn: e.titleEn, descriptionEs: e.descriptionEs, descriptionEn: e.descriptionEn,
        category: e.category, icon: e.icon,
        suggestedPrice: clampAndRoundPrice(catalogPriceInMinor(e.suggestedMajor, currency), ctx, currency),
      });
      if (idea) out.push(idea);
    }
    return out;
  };

  const searchRef = fam.collection('ideaSearches').doc();
  const finish = async (
    source: 'ai' | 'catalog', ideas: ActivityIdea[], reason?: IdeasReason,
  ): Promise<SearchIdeasResult> => {
    await searchRef.create({
      kidId, topic, category, source, ideas, createdAt: Timestamp.fromDate(now),
      // a kid's topic is not kept: a Firestore TTL policy deletes the search after this
      expiresAt: Timestamp.fromMillis(now.getTime() + SEARCH_KEEP_MS),
    });
    return reason ? { searchId: searchRef.id, source, ideas, reason } : { searchId: searchRef.id, source, ideas };
  };

  if (!kidSnap.exists || kidSnap.get('ideasEnabled') !== true
      || kidSnap.get('ideasConsent')?.textVersion !== IDEAS_CONSENT_VERSION) {
    return finish('catalog', catalogFill([], IDEAS_MAX), 'off');
  }

  const usageRef = fam.collection('ideaUsage').doc(`${kidId}_${bogotaDay(now)}`);
  const allowed = await db.runTransaction(async (tx) => {
    const usage = await tx.get(usageRef);
    const searches = (usage.get('searches') as number | undefined) ?? 0;
    if (searches >= IDEAS_DAILY_SEARCHES) return false;
    tx.set(usageRef, { searches: FieldValue.increment(1) }, { merge: true });
    return true;
  });
  if (!allowed) return finish('catalog', catalogFill([], IDEAS_MAX), 'limit');

  // Names never reach OpenAI: kids become "the kid", parents "mom or dad".
  const kidNames = nameVariants(kidsSnap.docs.map((s) => s.get('name')));
  const parentNames = nameVariants(membersSnap.docs.map((s) => parentName(s.get('displayName'))));
  const rep = REPLACEMENT[familyLang];
  const redact = (s: string) => redactNames(redactNames(s, kidNames, rep.kid), parentNames, rep.parent);
  const safeTopic = redact(topic);

  // Count is kept on failure: refunding would need a second write path a kid could abuse.
  let ideas: ActivityIdea[];
  let stage: FallbackStage = 'moderate-topic';
  try {
    if (safeTopic && (await deps.moderate([safeTopic]))[0] !== false) {
      return finish('ai', [], 'topic');
    }
    const unit = 10 ** minorDigits(currency);
    stage = 'generate';
    const raw = await deps.generate({
      topic: safeTopic,
      category,
      ageMode: ageModeFor(kidSnap.get('birthYear'), kidSnap.get('ageModeOverride') ?? null, now),
      lang: familyLang,
      currency,
      activities: active.map((a) => ({
        title: redact(familyLang === 'es' ? a.titleEs : a.titleEn),
        description: redact(familyLang === 'es' ? a.descriptionEs : a.descriptionEn).slice(0, PROMPT_DESCRIPTION_MAX),
        category: a.category,
        priceMajor: a.suggestedPrice / unit,
      })),
      price: ctx,
    });
    const seen = new Set(activeKeys);
    const valid: ActivityIdea[] = [];
    for (const r of raw.slice(0, IDEAS_MAX * 2)) {
      const idea = toIdea(r, ctx, currency);
      if (!idea) continue;
      // the kid picked a pillar: other pillars' ideas go, the catalog fills the gap
      if (category && idea.category !== category) continue;
      const keys = ideaKeys(idea);
      if (keys.some((k) => seen.has(k))) continue;
      keys.forEach((k) => seen.add(k));
      valid.push(idea);
    }
    stage = 'moderate-ideas';
    const flags = valid.length > 0 ? await deps.moderate(valid.map(moderationText)) : [];
    ideas = valid.filter((_, i) => flags[i] === false).slice(0, IDEAS_MAX);
  } catch (err) {
    // never log the error itself: it may echo the request, and the topic is the kid's text
    console.warn('searchIdeas fallback', { stage, status: fallbackStatus(err) });
    return finish('catalog', catalogFill([], IDEAS_MAX), 'unavailable');
  }

  if (ideas.length >= IDEAS_MIN) return finish('ai', ideas);
  const filled = [...ideas, ...catalogFill(ideas, IDEAS_MIN)];
  return finish(ideas.length > 0 ? 'ai' : 'catalog', filled);
}

/**
 * Fakes for the emulator: the app and e2e suites must never reach OpenAI.
 * A topic with "bloquear" is flagged; one with "fallar" makes the model fail.
 */
export function emulatorIdeasDeps(): IdeasDeps {
  const fixtures: Record<Pillar, [string, string][]> = {
    learn: [['Aprende tres palabras nuevas', 'Learn three new words'], ['Mapa de tu barrio', 'Map of your neighbourhood'],
      ['Cuenta las estrellas del cuento', 'Count the stars in the story'], ['Experimento con agua', 'Water experiment']],
    courage: [['Prueba una comida nueva', 'Try a new food'], ['Cuenta un chiste en la cena', 'Tell a joke at dinner'],
      ['Llama a la abuela tú solo', 'Call grandma on your own'], ['Canta una canción en casa', 'Sing a song at home']],
    ideas: [['Inventa un juego de mesa', 'Invent a board game'], ['Diseña un cartel', 'Design a poster'],
      ['Crea un cuento ilustrado', 'Create an illustrated story'], ['Arma un robot de cartón', 'Build a cardboard robot']],
    help: [['Doblar las toallas', 'Fold the towels'], ['Poner la mesa', 'Set the table'],
      ['Ayudar a hacer la lista', 'Help make the list'], ['Organizar los zapatos', 'Sort the shoes']],
  };
  const icon: Record<Pillar, string> = { learn: 'book', courage: 'lion', ideas: 'bulb', help: 'helping' };
  return {
    now: () => new Date(),
    moderate: async (texts) => texts.map((t) => t.toLowerCase().includes('bloquear')),
    generate: async (input) => {
      // lets the app suites reach the "unavailable" fallback
      if (input.topic.toLowerCase().includes('fallar')) throw new Error('openai 503');
      const pillar = input.category ?? 'learn';
      const priceMajor = Math.max(1, Math.round(input.price.median / 10 ** minorDigits(input.currency)));
      return fixtures[pillar].map(([titleEs, titleEn]) => ({
        titleEs, titleEn,
        descriptionEs: `${titleEs}, en casa y con calma.`,
        descriptionEn: `${titleEn}, at home and calmly.`,
        category: pillar, icon: icon[pillar], priceMajor,
      }));
    },
  };
}
