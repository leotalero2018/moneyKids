import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  IDEAS_DAILY_REQUESTS, IDEAS_MAX_PENDING, bogotaDay, normalizeTitle, validateId, validateIdea,
  type ActivityIconId, type ActivityIdea, type Pillar,
} from '@money-kids/shared';
import { assertKidCaller, assertParentCaller, checked, type CallerAuth } from './auth.js';

export interface ApprovalEdits {
  title?: string;
  description?: string;
  category?: Pillar;
  icon?: ActivityIconId;
  /** minor units of the family currency */
  price?: number;
}

const EDIT_KEYS = new Set(['title', 'description', 'category', 'icon', 'price']);

/**
 * A kid asks for one idea of one of their own searches. The request carries
 * the server-written idea, never kid text; its id `${searchId}_${index}` makes
 * the same idea (declined ones included) impossible to request twice.
 */
export async function requestActivityCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: unknown,
  now: () => Date,
): Promise<{ requestId: string }> {
  const d = (data ?? {}) as Record<string, unknown>;
  const { familyId, searchId, index } = checked(() => {
    const familyId = validateId(d.familyId, 'familyId');
    const searchId = validateId(d.searchId, 'searchId');
    if (typeof d.index !== 'number' || !Number.isInteger(d.index) || d.index < 0) {
      throw new Error('index must be a non-negative integer');
    }
    return { familyId, searchId, index: d.index };
  });
  const kidId = assertKidCaller(familyId, auth);
  const fam = db.doc(`families/${familyId}`);

  const search = await fam.collection('ideaSearches').doc(searchId).get();
  if (!search.exists) throw new HttpsError('not-found', 'search not found');
  if (search.get('kidId') !== kidId) throw new HttpsError('permission-denied', 'not your search');
  const ideas = search.get('ideas');
  if (!Array.isArray(ideas) || index >= ideas.length) {
    throw new HttpsError('invalid-argument', 'index out of range');
  }
  // searches are server-written and already validated; checked again so a
  // request can never carry anything an activity could not hold
  const idea = validateIdea(ideas[index]);
  if (!idea) throw new HttpsError('failed-precondition', 'idea is not valid');

  const requestId = `${searchId}_${index}`;
  const at = now();
  const requestRef = fam.collection('activityRequests').doc(requestId);
  const usageRef = fam.collection('ideaUsage').doc(`${kidId}_${bogotaDay(at)}`);
  // every pending request of the family: the kid's own count, and the same
  // idea already waiting from a sibling (or another search) is not asked twice
  const pendingQuery = fam.collection('activityRequests').where('status', '==', 'pending');
  const titles = new Set([normalizeTitle(idea.titleEs), normalizeTitle(idea.titleEn)]);

  await db.runTransaction(async (tx) => {
    const [existing, pending, usage] = await Promise.all([
      tx.get(requestRef), tx.get(pendingQuery), tx.get(usageRef),
    ]);
    if (existing.exists) throw new HttpsError('already-exists', 'idea already requested');
    const waiting = pending.docs.map((doc) => doc.data());
    if (waiting.some((r) => titles.has(normalizeTitle(String(r.idea?.titleEs ?? '')))
        || titles.has(normalizeTitle(String(r.idea?.titleEn ?? ''))))) {
      throw new HttpsError('already-exists', 'already-pending');
    }
    if (waiting.filter((r) => r.kidId === kidId).length >= IDEAS_MAX_PENDING) throw new HttpsError('resource-exhausted', 'pending-limit');
    const counted = usage.get('requests');
    const requests = typeof counted === 'number' ? counted : 0;
    if (requests >= IDEAS_DAILY_REQUESTS) throw new HttpsError('resource-exhausted', 'daily-limit');
    // merge + increment: the same doc holds searchIdeas' `searches` count
    tx.set(usageRef, { requests: FieldValue.increment(1) }, { merge: true });
    tx.create(requestRef, {
      kidId, searchId, index, idea, status: 'pending', createdAt: Timestamp.fromDate(at),
      decidedBy: null, decidedAt: null, activityId: null,
    });
  });
  return { requestId };
}

function parseEdits(raw: unknown): ApprovalEdits {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('edits must be an object');
  const e = raw as Record<string, unknown>;
  for (const k of Object.keys(e)) {
    if (!EDIT_KEYS.has(k)) throw new Error(`unknown edit ${k}`);
  }
  for (const k of ['title', 'description', 'category', 'icon'] as const) {
    if (e[k] !== undefined && typeof e[k] !== 'string') throw new Error(`${k} must be a string`);
  }
  if (e.price !== undefined && typeof e.price !== 'number') throw new Error('price must be a number');
  // ranges, enums and lengths are checked on the built activity by validateIdea
  return e as ApprovalEdits;
}

/**
 * A parent approves (creating the activity) or declines a pending request.
 * The transaction requires `pending`, so between two parents the first
 * decision wins. The activity passes the same checks as `actShapeOk`.
 */
export async function decideActivityRequestCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: unknown,
): Promise<{ activityId: string | null }> {
  const d = (data ?? {}) as Record<string, unknown>;
  const { familyId, requestId, decision, edits } = checked(() => {
    const familyId = validateId(d.familyId, 'familyId');
    const requestId = validateId(d.requestId, 'requestId');
    if (d.decision !== 'approve' && d.decision !== 'decline') {
      throw new Error("decision must be 'approve' or 'decline'");
    }
    return { familyId, requestId, decision: d.decision, edits: parseEdits(d.edits) };
  });
  await assertParentCaller(db, familyId, auth);
  const uid = auth!.uid;
  const fam = db.doc(`families/${familyId}`);
  const requestRef = fam.collection('activityRequests').doc(requestId);

  return db.runTransaction(async (tx) => {
    const req = await tx.get(requestRef);
    if (!req.exists) throw new HttpsError('not-found', 'request not found');
    if (req.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'already-decided');
    const decided = { decidedBy: uid, decidedAt: FieldValue.serverTimestamp() };

    if (decision === 'decline') {
      tx.update(requestRef, { status: 'declined', ...decided });
      return { activityId: null };
    }

    const stored = req.get('idea') as ActivityIdea;
    const title = edits.title?.trim();
    const description = edits.description?.trim();
    // an edited text goes to both languages, like the parent's own form;
    // untouched texts keep the model's es/en pair
    const built = validateIdea({
      ...stored,
      ...(title ? { titleEs: title, titleEn: title } : {}),
      ...(description ? { descriptionEs: description, descriptionEn: description } : {}),
      ...(edits.category !== undefined ? { category: edits.category } : {}),
      ...(edits.icon !== undefined ? { icon: edits.icon } : {}),
      ...(edits.price !== undefined ? { suggestedPrice: edits.price } : {}),
    });
    if (!built) throw new HttpsError('invalid-argument', 'the activity is not valid');

    const activityRef = fam.collection('activities').doc();
    // exactly the keys actShapeOk allows
    tx.create(activityRef, {
      titleEs: built.titleEs, titleEn: built.titleEn,
      descriptionEs: built.descriptionEs, descriptionEn: built.descriptionEn,
      suggestedPrice: built.suggestedPrice, category: built.category, icon: built.icon,
      repeatable: true, active: true, createdBy: uid, createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(requestRef, { status: 'approved', ...decided, activityId: activityRef.id });
    return { activityId: activityRef.id };
  });
}
