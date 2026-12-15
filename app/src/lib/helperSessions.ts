import {
  collection, doc, documentId, getDocs, orderBy, query, serverTimestamp, setDoc, updateDoc,
  where, writeBatch, type DocumentData, type Firestore, type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { HELPER_LINK_WINDOW_HOURS, HELPER_MAX_TURN_CHARS, turnId } from '@money-kids/shared';
import type { FirebaseBundle } from '../firebase.js';

export interface HelperSession {
  id: string;
  kidId: string;
  activityId: string;
  activityTitle: string;
  startedAt: Date;
  endsBy: Date;
  invoiceId: string | null;
  flagged: boolean;
  flagReasons: string[];
  seenByParentAt: Date | null;
}

export interface HelperTurn {
  id: string;
  who: 'kid' | 'helper' | 'flag';
  text: string;
  /** null while the server timestamp is still pending locally */
  at: Date | null;
}

type Snap = Pick<QueryDocumentSnapshot<DocumentData>, 'id' | 'data'>;

const toDate = (t: Timestamp | null | undefined): Date | null => (t ? t.toDate() : null);

export function toHelperSession(snap: Snap): HelperSession {
  const d = snap.data();
  return {
    id: snap.id,
    kidId: d.kidId,
    activityId: d.activityId,
    activityTitle: d.activityTitle,
    startedAt: toDate(d.startedAt) as Date,
    endsBy: toDate(d.endsBy) as Date,
    invoiceId: d.invoiceId ?? null,
    flagged: d.flagged === true,
    flagReasons: d.flagReasons ?? [],
    seenByParentAt: toDate(d.seenByParentAt),
  };
}

export function toHelperTurn(snap: Snap): HelperTurn {
  const d = snap.data();
  return { id: snap.id, who: d.who, text: d.text, at: toDate(d.at) };
}

const sessions = (db: Firestore, familyId: string) =>
  collection(db, `families/${familyId}/helperSessions`);

/** Create-only: the rules refuse any rewrite of a turn. */
export async function appendTurn(
  fb: FirebaseBundle, familyId: string, sessionId: string, index: number,
  who: HelperTurn['who'], text: string,
): Promise<void> {
  await setDoc(
    doc(fb.db, `families/${familyId}/helperSessions/${sessionId}/turns/${turnId(index)}`),
    { who, text: text.slice(0, HELPER_MAX_TURN_CHARS), at: serverTimestamp() },
  );
}

/**
 * Attaches the kid's not-yet-linked sessions of an activity to the invoice
 * just sent: only those started in the last HELPER_LINK_WINDOW_HOURS, so an
 * old conversation about a repeatable activity never lands on a later
 * invoice. The rules enforce the same window. The kidId filter is required:
 * the rules only let a kid list sessions with it. The window is applied here
 * rather than in the query so no new composite index is needed; a kid's
 * unlinked sessions for one activity are few.
 */
export async function linkHelperSessions(fb: FirebaseBundle, args: {
  familyId: string; kidId: string; activityId: string; invoiceId: string; now?: Date;
}): Promise<number> {
  const snap = await getDocs(query(
    sessions(fb.db, args.familyId),
    where('kidId', '==', args.kidId),
    where('activityId', '==', args.activityId),
    where('invoiceId', '==', null),
  ));
  // a minute of slack under the rules' window, so a phone clock running a
  // little fast never asks for a link the rules then refuse
  const cutoff = (args.now ?? new Date()).getTime() - HELPER_LINK_WINDOW_HOURS * 3600e3 + 60e3;
  const recent = snap.docs.filter((d) => {
    const started = (d.get('startedAt') as Timestamp | null)?.toMillis();
    return started !== undefined && started >= cutoff;
  });
  if (recent.length === 0) return 0;
  const batch = writeBatch(fb.db);
  recent.forEach((d) => batch.update(d.ref, { invoiceId: args.invoiceId }));
  await batch.commit();
  return recent.length;
}

export const sessionsQuery = {
  forInvoice: (db: Firestore, familyId: string, invoiceId: string) =>
    query(sessions(db, familyId), where('invoiceId', '==', invoiceId)),
  forKidWeek: (db: Firestore, familyId: string, kidId: string, weekStart: Date, weekEnd: Date) =>
    query(
      sessions(db, familyId),
      where('kidId', '==', kidId),
      where('startedAt', '>=', weekStart),
      where('startedAt', '<', weekEnd),
      orderBy('startedAt', 'desc'),
    ),
  unseenFlags: (db: Firestore, familyId: string, kidId: string) =>
    query(
      sessions(db, familyId),
      where('kidId', '==', kidId),
      where('flagged', '==', true),
      where('seenByParentAt', '==', null),
    ),
};

export const turnsQuery = (db: Firestore, familyId: string, sessionId: string) =>
  query(
    collection(db, `families/${familyId}/helperSessions/${sessionId}/turns`),
    orderBy(documentId()),
  );

export async function markSeen(
  fb: FirebaseBundle, familyId: string, sessionId: string,
): Promise<void> {
  await updateDoc(
    doc(fb.db, `families/${familyId}/helperSessions/${sessionId}`),
    { seenByParentAt: serverTimestamp() },
  );
}
