# Kid take-back Implementation Plan

**Goal:** kids can take back (edit) or delete an invoice they sent by mistake, and manage photos and audio while editing.
**Spec:** docs/superpowers/specs/2026-12-15-kid-take-back-design.md
**Stack:** shared TS state machine, Firestore/Storage rules + rules-tests, React app (Vitest against emulators), i18n es/en.

## Global Constraints
- Only `sent` invoices whose latest event `from == 'draft'` can be taken back; only the owner kid.
- Events stay immutable except deletion together with their draft invoice in one batch.
- Copy: es "Editar", "Borrar", "¿Borrar esta factura?", history "La retiró para corregirla"; en "Edit", "Delete", "Delete this invoice?", "Took it back to fix it". Company name "Kiwi".
- Node 22 and repo firebase-tools for every suite.

## Review Focus
1. A parent-answered invoice (returned→sent) must not be take-backable, in rules and UI.
2. Deleting must remove Storage files before the doc (rules need the draft to exist) and survive a missing file.
3. A parent with the invoice open when it is taken back sees a sensible state (history label, no approve on a draft).
4. A sibling can never take back or delete another kid's invoice or events.
5. The transition conformance matrix still covers every pair.

### Task 1: state machine + rules
- shared `TRANSITION_MAP` adds `'sent->draft': ['kid']`; shared test lists it.
- firestore.rules: kid take-back update rule; event delete rule; conformance test seeds a `sent` invoice with `e1 {from:'draft'}` so the kid row tests the real condition.
- rules tests (`packages/rules-tests/src/takeBack.test.ts`): take-back ok from draft-origin; denied when last event from 'returned'; denied extra fields; denied sibling; denied parent; delete invoice + events batch ok for draft; event delete denied while invoice survives; denied on non-draft; denied sibling.

### Task 2: app library
- `takeBackInvoice(fb, {familyId, invoice})` batch: status draft, eventCount+1, event `{from:'sent', to:'draft', actorUid, at, note:'', kidId}`.
- `deleteInvoice(fb, {familyId, invoice})`: take back if sent; delete Storage files in photoPaths + voicePath (ignore object-not-found); batch-delete events e1..eN and the invoice.
- tests in `app/src/lib/kidInvoice.test.ts` against emulators.

### Task 3: UI
- InvoiceNegotiation: latest event read; sent+draft-origin → Editar / Borrar (confirm dialog); draft → Borrar; InvoicePhotos for every UNSENT status; after delete navigate to /kid/invoices.
- InvoiceDetail (parent): history label for `to == 'draft'`.
- i18n es/en; tests in InvoiceNegotiation.test.tsx and InvoiceDetail.test.tsx.
