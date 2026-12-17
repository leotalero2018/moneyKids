import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import {
  validateId, validateNote, validatePunishReason, validateRequestId, type PunishReason,
} from '@money-kids/shared';
import { checked, assertParentCaller, type CallerAuth } from './auth.js';

/**
 * Takes money off what a kid can spend, with the reason they will be shown.
 * `taken` is false when this very request had already been done: nothing moved now.
 */
export async function punishKidCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: {
    familyId: string; kidId: string; amount: number;
    reason: PunishReason; note: string; requestId: string;
  },
): Promise<{ taken: boolean }> {
  checked(() => {
    validateId(data.familyId, 'familyId');
    validateId(data.kidId, 'kidId');
    // becomes part of the ledger document ID
    validateRequestId(data.requestId);
    validatePunishReason(data.reason);
    validateNote(data.note);
    // "other" says nothing by itself: the kid must still learn why
    if (data.reason === 'other' && data.note.trim() === '') throw new Error('note is required for reason other');
  });
  await assertParentCaller(db, data.familyId, auth);
  if (!Number.isInteger(data.amount) || data.amount <= 0) {
    throw new HttpsError('invalid-argument', 'amount must be a positive integer');
  }
  return db.runTransaction(async (tx) => {
    const entryRef = db.doc(`families/${data.familyId}/ledger/punishment_${data.requestId}`);
    const existing = await tx.get(entryRef);
    if (existing.exists) {
      const identical = existing.get('kidId') === data.kidId
        && existing.get('amount') === data.amount
        && existing.get('reason') === data.reason
        && existing.get('note') === data.note
        && existing.get('createdBy') === auth!.uid;
      if (identical) return { taken: false }; // a retry: already taken, never twice
      throw new HttpsError('already-exists', 'requestId reused with mismatched payload');
    }
    const kidRef = db.doc(`families/${data.familyId}/kids/${data.kidId}`);
    const kid = await tx.get(kidRef);
    if (!kid.exists) throw new HttpsError('not-found', 'kid not found');
    const current: number = kid.get('spendableBalance') ?? 0;
    if (data.amount > current) {
      throw new HttpsError('failed-precondition', 'punishment exceeds spendable balance');
    }
    tx.create(entryRef, {
      kidId: data.kidId, type: 'punishment', balance: 'spendable', amount: data.amount,
      reason: data.reason, note: data.note, createdBy: auth!.uid, at: FieldValue.serverTimestamp(),
    });
    tx.update(kidRef, { spendableBalance: FieldValue.increment(-data.amount) });
    return { taken: true };
  });
}

/** Returns a punishment in full, once, whichever parent asks. Both entries stay in the ledger. */
export async function undoPunishmentCore(
  db: Firestore,
  auth: CallerAuth | undefined,
  data: { familyId: string; punishmentId: string },
): Promise<void> {
  checked(() => {
    validateId(data.familyId, 'familyId');
    validateId(data.punishmentId, 'punishmentId');
  });
  await assertParentCaller(db, data.familyId, auth);
  await db.runTransaction(async (tx) => {
    const ledger = db.collection(`families/${data.familyId}/ledger`);
    const undoRef = ledger.doc(`undo_${data.punishmentId}`);
    const entry = await tx.get(ledger.doc(data.punishmentId));
    if (!entry.exists) throw new HttpsError('not-found', 'punishment not found');
    if (entry.get('type') !== 'punishment') {
      throw new HttpsError('failed-precondition', 'only a punishment can be returned');
    }
    if ((await tx.get(undoRef)).exists) return; // already returned, by this parent or the other
    const kidId: string = entry.get('kidId');
    const amount: number = entry.get('amount');
    tx.create(undoRef, {
      kidId, type: 'punishment-undo', balance: 'spendable', amount,
      undoes: data.punishmentId, createdBy: auth!.uid, at: FieldValue.serverTimestamp(),
    });
    tx.update(db.doc(`families/${data.familyId}/kids/${kidId}`), {
      spendableBalance: FieldValue.increment(amount),
    });
  });
}
