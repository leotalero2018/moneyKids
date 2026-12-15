import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { isRedirectLine } from '@money-kids/shared';

// Marks a helper session ⚠️ when the helper sent the kid to an adult. Only the
// server writes flagged/flagReasons, and a flag is never unset: this only ever
// writes flagged: true and unions in a reason.
export async function flagFromTurnCore(
  db: Firestore,
  familyId: string,
  sessionId: string,
  turn: { who: string; text: string },
): Promise<boolean> {
  let reason: string;
  if (turn.who === 'flag') {
    reason = String(turn.text ?? '').trim() || 'tell_an_adult';
  } else if (turn.who === 'helper' && isRedirectLine(String(turn.text ?? ''))) {
    reason = 'redirect';
  } else {
    return false;
  }
  try {
    // update() fails closed: it never creates a session doc that does not exist.
    await db.doc(`families/${familyId}/helperSessions/${sessionId}`).update({
      flagged: true,
      flagReasons: FieldValue.arrayUnion(reason),
    });
  } catch (e) {
    if ((e as { code?: unknown }).code === 5) return false; // gRPC NOT_FOUND
    throw e;
  }
  return true;
}
