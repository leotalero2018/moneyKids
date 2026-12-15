import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  HELPER_CONSENT_VERSION, HELPER_DAILY_SESSIONS, HELPER_SESSION_SECONDS,
  ageModeFor, bogotaDay, validateId,
} from '@money-kids/shared';
import { assertKidCaller, checked, type CallerAuth } from './auth.js';
import { helperInstructions, type HelperCategory } from './helperPrompt.js';
import { realtimeSessionConfig, type RealtimeSessionConfig } from './openaiRealtime.js';

export interface HelperDeps {
  mint(session: RealtimeSessionConfig, ttlSeconds: number): Promise<{ value: string; expiresAt: number }>;
  now(): Date;
}

export interface StartHelperSessionResult {
  sessionId: string;
  clientSecret: string;
  expiresAt: number;
}

const CATEGORIES: HelperCategory[] = ['learn', 'courage', 'ideas', 'help'];
// The client secret outlives the 5-minute session so a slow connect still works.
const SECRET_TTL_SECONDS = 600;

export async function startHelperSessionCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: unknown,
  deps: HelperDeps,
): Promise<StartHelperSessionResult> {
  const d = (data ?? {}) as Record<string, unknown>;
  const { familyId, activityId, lang } = checked(() => {
    const familyId = validateId(d.familyId, 'familyId');
    const activityId = validateId(d.activityId, 'activityId');
    if (d.lang !== 'es' && d.lang !== 'en') throw new Error("lang must be 'es' or 'en'");
    return { familyId, activityId, lang: d.lang as 'es' | 'en' };
  });
  const kidId = assertKidCaller(familyId, auth);

  const kidSnap = await db.doc(`families/${familyId}/kids/${kidId}`).get();
  if (!kidSnap.exists || kidSnap.get('helperEnabled') !== true
      || kidSnap.get('helperConsent')?.textVersion !== HELPER_CONSENT_VERSION) {
    throw new HttpsError('failed-precondition', 'helper-off');
  }

  const actSnap = await db.doc(`families/${familyId}/activities/${activityId}`).get();
  if (!actSnap.exists || actSnap.get('active') !== true) {
    throw new HttpsError('failed-precondition', 'activity-inactive');
  }

  const title = String(actSnap.get(lang === 'es' ? 'titleEs' : 'titleEn') ?? '');
  const description = String(actSnap.get(lang === 'es' ? 'descriptionEs' : 'descriptionEn') ?? '');
  const rawCategory = actSnap.get('category');
  const category: HelperCategory = CATEGORIES.includes(rawCategory) ? rawCategory : 'learn';
  const now = deps.now();
  const ageMode = ageModeFor(kidSnap.get('birthYear'), kidSnap.get('ageModeOverride') ?? null, now);

  const usageRef = db.doc(`families/${familyId}/helperUsage/${kidId}_${bogotaDay(now)}`);
  const sessionRef = db.collection(`families/${familyId}/helperSessions`).doc();
  await db.runTransaction(async (tx) => {
    const usage = await tx.get(usageRef);
    const count = (usage.get('count') as number | undefined) ?? 0;
    if (count >= HELPER_DAILY_SESSIONS) throw new HttpsError('resource-exhausted', 'daily-limit');
    tx.set(usageRef, { count: FieldValue.increment(1) }, { merge: true });
    tx.create(sessionRef, {
      kidId, activityId, activityTitle: title, lang, ageMode,
      startedAt: Timestamp.fromDate(now),
      endsBy: Timestamp.fromMillis(now.getTime() + HELPER_SESSION_SECONDS * 1000),
      invoiceId: null, flagged: false, flagReasons: [], seenByParentAt: null,
    });
  });

  // The session and the count are kept if minting fails: refunding would need
  // a second write path a kid could abuse. A failed start uses one of the 4.
  try {
    const instructions = helperInstructions({ title, description, category, ageMode, lang });
    const secret = await deps.mint(realtimeSessionConfig(instructions, lang), SECRET_TTL_SECONDS);
    return { sessionId: sessionRef.id, clientSecret: secret.value, expiresAt: secret.expiresAt };
  } catch {
    // never log the error body: it may echo request headers
    throw new HttpsError('unavailable', 'helper-unavailable');
  }
}
