import {
  collection, doc, documentId, getDocs, orderBy, query, serverTimestamp, setDoc, updateDoc,
  where, writeBatch, type DocumentData, type Firestore, type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { HELPER_MAX_TURN_CHARS, turnId } from '@money-kids/shared';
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
 * just sent. The kidId filter is required: the rules only let a kid list
 * sessions with it.
 */
export async function linkHelperSessions(fb: FirebaseBundle, args: {
  familyId: string; kidId: string; activityId: string; invoiceId: string;
}): Promise<number> {
  const snap = await getDocs(query(
    sessions(fb.db, args.familyId),
    where('kidId', '==', args.kidId),
    where('activityId', '==', args.activityId),
    where('invoiceId', '==', null),
  ));
  if (snap.empty) return 0;
  const batch = writeBatch(fb.db);
  snap.docs.forEach((d) => batch.update(d.ref, { invoiceId: args.invoiceId }));
  await batch.commit();
  return snap.size;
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
