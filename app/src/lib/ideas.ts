import {
  collection, doc, limit, orderBy, query, serverTimestamp, updateDoc, where, type Firestore, type Timestamp,
} from 'firebase/firestore';
import { IDEAS_CONSENT_VERSION, type ActivityIdea } from '@money-kids/shared';
import type { FirebaseBundle } from '../firebase.js';

export interface ActivityRequestDoc {
  id: string;
  kidId: string;
  searchId: string;
  index: number;
  idea: ActivityIdea;
  status: 'pending' | 'approved' | 'declined';
  createdAt: Timestamp;
  decidedBy: string | null;
  decidedAt: Timestamp | null;
  activityId: string | null;
}

const requests = (db: Firestore, familyId: string) =>
  collection(db, `families/${familyId}/activityRequests`);

export const requestsQuery = {
  /** The kidId filter is required: the rules only let a kid list their own. */
  forKid: (db: Firestore, familyId: string, kidId: string) =>
    query(requests(db, familyId), where('kidId', '==', kidId), orderBy('createdAt', 'desc')),
  pending: (db: Firestore, familyId: string) =>
    query(requests(db, familyId), where('status', '==', 'pending'), orderBy('createdAt', 'desc')),
  /** The parent's history, newest first; same (status, createdAt) index as `pending`. */
  decided: (db: Firestore, familyId: string, max = 20) =>
    query(
      requests(db, familyId), where('status', 'in', ['approved', 'declined']),
      orderBy('createdAt', 'desc'), limit(max),
    ),
};

/**
 * The parent's switch for AI ideas. Same shape as the voice helper's: turning
 * off keeps the consent record (it is what the parent agreed to); turning on
 * writes it, stamped by the server and the parent's uid.
 */
export async function setIdeasEnabled(
  fb: FirebaseBundle, args: { familyId: string; kidId: string; enabled: boolean },
): Promise<void> {
  const ref = doc(fb.db, `families/${args.familyId}/kids/${args.kidId}`);
  if (!args.enabled) {
    await updateDoc(ref, { ideasEnabled: false });
    return;
  }
  const byUid = fb.auth.currentUser?.uid;
  if (!byUid) throw new Error('not signed in');
  await updateDoc(ref, {
    ideasEnabled: true,
    ideasConsent: { byUid, at: serverTimestamp(), textVersion: IDEAS_CONSENT_VERSION },
  });
}

/**
 * Switches ideas back on for a kid whose stored consent is already the current
 * text version: no new consent record, so who agreed (and when) is kept.
 */
export async function turnIdeasBackOn(
  fb: FirebaseBundle, args: { familyId: string; kidId: string },
): Promise<void> {
  await updateDoc(doc(fb.db, `families/${args.familyId}/kids/${args.kidId}`), { ideasEnabled: true });
}

export type IdeaErrorKey =
  | 'ideas.errors.pendingLimit' | 'ideas.errors.dailyLimit'
  | 'ideas.errors.alreadyRequested' | 'ideas.errors.alreadyPending' | 'ideas.errors.alreadyDecided'
  | 'common.error';

/** Maps the requestActivity / decideActivityRequest failures to a kid-friendly message. */
export function ideaErrorKey(err: unknown): IdeaErrorKey {
  const e = err as { code?: unknown; message?: unknown } | null;
  // the client SDK prefixes server codes with "functions/"
  const code = typeof e?.code === 'string' ? e.code.replace(/^functions\//, '') : '';
  const message = typeof e?.message === 'string' ? e.message : '';
  // the same idea already waiting for a parent (a sibling's, or another search's)
  if (code === 'already-exists' && message === 'already-pending') return 'ideas.errors.alreadyPending';
  if (code === 'already-exists') return 'ideas.errors.alreadyRequested';
  if (code === 'resource-exhausted' && message === 'pending-limit') return 'ideas.errors.pendingLimit';
  if (code === 'resource-exhausted' && message === 'daily-limit') return 'ideas.errors.dailyLimit';
  if (code === 'failed-precondition' && message === 'already-decided') return 'ideas.errors.alreadyDecided';
  console.warn('ideas call failed:', code || err, message);
  return 'common.error';
}
