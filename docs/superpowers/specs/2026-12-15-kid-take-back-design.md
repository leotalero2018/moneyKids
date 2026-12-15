# Kids take back an invoice sent by mistake — design

**Status:** approved by the user on 2026-12-15 ("yes go ahead").

## Why
Kids send invoices by mistake (wrong photo, forgot the audio, tapped send too early). Today a sent invoice is locked for the kid and nothing can be deleted. The user asked to "keep it clean".

## What
- On a **sent** invoice that went **straight from draft** (the parent has never answered it), the kid sees **✏️ Editar** and **🗑️ Borrar** on the invoice screen.
- **Editar** = take it back: the invoice returns to **draft** (an event `sent → draft` by the kid is recorded). The same screen then lets the kid change the text, add/remove photos, re-record the voice note, and send again.
- **Borrar** asks once ("¿Borrar esta factura?"). It takes the invoice back if needed, deletes its photos and voice note from Storage, then deletes the invoice and its events in one batch. A plain draft can also be deleted from this screen.
- Photos (add/remove) are now on this screen for every kid-editable status (draft, returned, countered), next to the voice note that is already there.
- Parent: a taken-back invoice leaves the inbox until it is sent again; its history shows "La retiró para corregirla" / "Took it back to fix it". A deleted invoice disappears.

## Not
- No take-back once the parent approved, returned or countered — money may have moved, or a negotiation is under way (those statuses already have their own edit flow).
- No take-back of an invoice re-sent after a parent's return or counter (its history is a negotiation); it keeps today's flow.
- No price change on take-back (out of scope; the kid can delete and redo).

## Rules (enforced server-side)
- Shared state machine gains `sent → draft` for actor `kid`.
- Firestore: the owner kid may move `sent → draft` only if the latest event `e{eventCount}` has `from == 'draft'`, changing only `status` and `eventCount`, with the event in the same batch (existing event rules).
- Firestore: invoice delete stays "owner kid, status draft". Events stay immutable, except an owner kid may delete an event of a **draft** invoice in the same batch that deletes the invoice (`!existsAfter(invoice)`), so no orphaned history remains.
- Storage rules unchanged: deleting files happens after the take-back, while the invoice is a draft.

## Known effect
A 🐷 Ayúdame conversation linked to a deleted invoice stays in Progreso, without the invoice.

## Approaches considered
- A. Take back to draft, then edit/send (chosen by the user).
- B. Edit a sent invoice in place — rejected: the parent could approve a version that changed a second before.
