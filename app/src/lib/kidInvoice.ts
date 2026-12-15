import {
  collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { KID_EDITABLE, canTransition, type InvoiceStatus } from '@money-kids/shared';
import type { FirebaseBundle } from '../firebase.js';
import type { InvoiceDoc } from './invoiceActions.js';
import { linkHelperSessions } from './helperSessions.js';

const MAX_DESCRIPTION = 1000;
const MAX_NOTE = 500;
// Which statuses a kid may send from is the state machine's business, not a
// third copy of the same list. The callables import the same table; the
// Firestore rules cannot (they have no way to import TypeScript), so a
// conformance matrix in packages/rules-tests is what keeps those in step. A
// local array here would let the UI offer an action the rules then reject.
const canSend = (status: string): boolean => canTransition(status as InvoiceStatus, 'sent', 'kid');

export type Pillar = 'learn' | 'courage' | 'ideas' | 'help';

export interface DraftInput {
  familyId: string;
  kidId: string;
  activityId: string | null;
  description: string;
  requestedAmount: number;
  /** free-form invoices carry their own pillar; activity-backed ones inherit it */
  category?: Pillar | null;
}

function assertAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error('amount must be a positive integer in minor units');
  }
}

function assertDescription(description: string): void {
  if (description.length > MAX_DESCRIPTION) {
    throw new Error(`description must be at most ${MAX_DESCRIPTION} characters`);
  }
}

export interface DraftHandle {
  /** usable immediately: Firestore assigns the id locally */
  id: string;
  /** resolves when the SERVER has the write; rejects if the rules refuse it */
  written: Promise<void>;
}

/**
 * A draft is a real document, written before any photo upload: the Storage
 * rules authorize an upload by reading the linked invoice, and a draft that
 * only lived in component state would vanish with the device.
 *
 * Deliberately NOT async. `setDoc` resolves only when the server
 * acknowledges the write, so awaiting it offline never returns — and the
 * spec promises a kid can draft with no signal. The document is applied to
 * the local cache immediately, so the id and the draft are usable at once;
 * `written` is handed back separately so a caller can still surface a
 * rejection (a rules refusal, say) when it eventually arrives.
 *
 * The keys here are exactly the rules' whitelist. Adding one outside it —
 * even a harmless one — makes every create fail.
 */
export function createDraft(fb: FirebaseBundle, input: DraftInput): DraftHandle {
  assertAmount(input.requestedAmount);
  assertDescription(input.description);
  const ref = doc(collection(fb.db, `families/${input.familyId}/invoices`));
  const written = setDoc(ref, {
    kidId: input.kidId,
    activityId: input.activityId,
    description: input.description,
    photoPaths: [],
    status: 'draft',
    requestedAmount: input.requestedAmount,
    eventCount: 0,
    createdAt: serverTimestamp(),
    // omitted entirely when absent: `category: undefined` would be rejected,
    // and the field is optional in the rules
    ...(input.category ? { category: input.category } : {}),
  });
  return { id: ref.id, written };
}

export async function updateDraft(fb: FirebaseBundle, args: {
  familyId: string;
  invoiceId: string;
  status: string;
  fields: {
    description?: string;
    requestedAmount?: number;
    activityId?: string | null;
    category?: Pillar | null;
  };
}): Promise<void> {
  if (!KID_EDITABLE.includes(args.status as InvoiceStatus)) {
    throw new Error(`status ${args.status} is not kid-editable`);
  }
  const patch: Record<string, unknown> = {};
  if (args.fields.description !== undefined) {
    assertDescription(args.fields.description);
    patch.description = args.fields.description;
  }
  if (args.fields.requestedAmount !== undefined) {
    assertAmount(args.fields.requestedAmount);
    patch.requestedAmount = args.fields.requestedAmount;
  }
  // activityId is editable ONLY in draft. Sending it later would fail the
  // whole update and lose the kid's text, so drop it instead.
  if (args.fields.activityId !== undefined && args.status === 'draft') {
    patch.activityId = args.fields.activityId;
  }
  if (args.fields.category !== undefined && args.fields.category !== null) {
    patch.category = args.fields.category;
  }
  if (Object.keys(patch).length === 0) return;
  await updateDoc(doc(fb.db, `families/${args.familyId}/invoices/${args.invoiceId}`), patch);
}

/** Only a draft is deletable, and only by its owner — the rules enforce both. */
export async function deleteDraft(
  fb: FirebaseBundle, familyId: string, invoiceId: string,
): Promise<void> {
  await deleteDoc(doc(fb.db, `families/${familyId}/invoices/${invoiceId}`));
}

/**
 * Transition into `sent`, batched with its event — the invoice rule requires
 * existsAfter(events/e{newEventCount}) and the event rule checks `from`
 * against the pre-batch status, so neither write survives alone.
 *
 * `requestedAmount` on the event is required by the rules for every `→ sent`
 * transition and forbidden on any other: it snapshots the ask as of this
 * send, which is what keeps the negotiation history readable after a revision.
 */
export async function sendInvoice(fb: FirebaseBundle, args: {
  familyId: string;
  invoice: InvoiceDoc;
  note?: string;
}): Promise<void> {
  const uid = fb.auth.currentUser?.uid;
  if (!uid) throw new Error('no kid session');
  if (!canSend(args.invoice.status)) {
    throw new Error(`an invoice cannot be sent from ${args.invoice.status}`);
  }
  const note = args.note ?? '';
  if (note.length > MAX_NOTE) throw new Error(`note must be at most ${MAX_NOTE} characters`);

  const nextCount = args.invoice.eventCount + 1;
  const batch = writeBatch(fb.db);
  batch.update(doc(fb.db, `families/${args.familyId}/invoices/${args.invoice.id}`), {
    status: 'sent', eventCount: nextCount,
  });
  batch.set(
    doc(fb.db, `families/${args.familyId}/invoices/${args.invoice.id}/events/e${nextCount}`),
    {
      from: args.invoice.status, to: 'sent', actorUid: uid,
      at: serverTimestamp(), note, kidId: args.invoice.kidId,
      requestedAmount: args.invoice.requestedAmount,
    },
  );
  await batch.commit();

  // The send already succeeded; attaching helper conversations to it is a
  // convenience for the parent, so a failure here is logged and swallowed.
  // Log the invoice id only: no kid or session ids, never transcript text.
  if (args.invoice.activityId) {
    try {
      await linkHelperSessions(fb, {
        familyId: args.familyId, kidId: args.invoice.kidId,
        activityId: args.invoice.activityId, invoiceId: args.invoice.id,
      });
    } catch {
      console.warn(`could not link helper sessions to invoice ${args.invoice.id}`);
    }
  }
}
