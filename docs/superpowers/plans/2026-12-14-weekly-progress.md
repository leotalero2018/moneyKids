# Weekly Progress ("📈 Progreso") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-kid weekly report tab for parents, plus an optional approval comment.

**Architecture:** The `approveInvoice` callable gains an optional `note`, stored as `approvalNote` and `approvedAt` on the invoice. A pure `lib/progress.ts` does week math and aggregation. `screens/Progress.tsx` replaces Payouts as a tab, reusing its payout form, and reads approved invoices plus a paged ledger.

**Tech Stack:** React 18 + Vite, Firebase v10 client, Cloud Functions v2 (onCall), Vitest against emulators, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-weekly-progress-design.md`

## Global Constraints
- Note: trimmed, ≤ 500 chars, optional (same rule as return/counter notes).
- Week: Monday 00:00 to Sunday, device time zone; no navigating past the current week.
- Trend: 8 weeks, ending at the selected week.
- Wallet pages: 20 entries; ledger `amount` is positive. `credit`/`savings-credit` add, `payout` subtracts, from the `balance` named on the entry.
- Copy in es and en; the tab is labelled "Progreso" / "Progress", icon 📈; `/payouts` redirects to `/progress`.

## Review Focus
- A kid with no approvals at all: every section renders zeros or empty, with no crash (Task 3 test `empty kid`).
- Old approved invoices without `approvedAt`: they fall back to the ledger entry time, else `createdAt` (Task 2 test `approval time fallback`).
- A week starting on Sunday night across a time zone: Sunday belongs to the week starting the previous Monday (Task 2 test `sunday belongs to previous week`).
- A note of whitespace only is stored as no note (Task 1 test).
- A family with several kids: switching chips resets the wallet paging to the first page (Task 3 test `switching kid`).

---

### Task 1: Approval comment end to end

**Files:**
- Modify: `functions/src/approval.ts` (`approveInvoiceCore` data `{familyId, invoiceId, note?}`; `approveInTransaction` opts `note?: string`), test `functions/src/approval.test.ts`
- Modify: `app/src/lib/callables.ts` (approveInvoice input gets `note?: string`), `app/src/lib/invoiceActions.ts` (`InvoiceDoc.approvalNote?: string | null; approvedAt?: Timestamp`)
- Modify: `app/src/screens/InvoiceDetail.tsx` (Aprobar sends `note`; hint `review.noteHint`), `app/src/screens/kid/KidInvoices.tsx` (💬 approvalNote on approved), plus tests
- Modify: `firestore.indexes.json` (invoices: kidId ASC, status ASC, createdAt DESC)

**Interfaces:** Produces the invoice fields `approvalNote: string | null` and `approvedAt: Timestamp` (server time), set only by approval. The approval event gets `note` when a note was given.

- [ ] Test `approval.test.ts`: approve with note `'  ¡Muy bien!  '` → invoice `approvalNote === '¡Muy bien!'`, `approvedAt` set, event `note === '¡Muy bien!'`; note `'   '` → `approvalNote === null`; note of 501 chars → `invalid-argument`; no note → approves as before.
- [ ] Run `npm run test:functions` (emulators): FAIL.
- [ ] Implement: validate in `approveInvoiceCore` (string or undefined, trimmed length ≤ 500). Pass it through `opts.note`; `acceptCounterOffer` passes nothing.
- [ ] Tests: InvoiceDetail "Aprobar sends the typed message" (mock `callables`, or read back `approvalNote` from the emulator); KidInvoices "approved invoice shows the parent's comment".
- [ ] Run the function and app tests: PASS. Commit.

### Task 2: Week math and aggregation (`app/src/lib/progress.ts`)

**Interfaces (produces):**
- `weekStart(d: Date): Date`: Monday 00:00 local.
- `approvalTime(inv: ProgressInvoice, ledgerAt: Map<string, Date>): Date`
- `weekSummary(invoices: ProgressInvoice[], ledgerAt: Map<string, Date>, week: Date): { count: number; earned: number; saved: number; byPillar: Record<Pillar, number>; items: ProgressInvoice[] }`
- `weeklyCounts(invoices, ledgerAt, lastWeek: Date, n = 8): { week: Date; count: number }[]`, oldest first.
- `withRunningBalance(entries: LedgerRow[], spendable: number, savings: number): (LedgerRow & { after: number })[]`, newest first.
- `ProgressInvoice` = id, activityId, category, description, approvedAmount, deductions, approvedAt?, createdAt, approvalNote?, counterOffer?. `LedgerRow` = id, type, balance, amount, at, invoiceId?.
- `reasonFor(inv): string | null`: approvalNote, else counterOffer.note, else null.

- [ ] Tests `progress.test.ts`: `weekStart` of Wed 2026-12-16 → Mon 2026-12-14; `sunday belongs to previous week` (Sun 2026-12-20 23:30 → Mon 2026-12-14); `approval time fallback` (approvedAt > ledgerAt > createdAt); summary counts/earned/saved (saved = sum of savings deductions) and pillar counts; 8 buckets with zeros; running balance where a payout reduces only its own pile; reasonFor priority.
- [ ] Implement; tests PASS. Commit.

### Task 3: Progreso screen and tab

**Files:**
- Create: `app/src/screens/Progress.tsx`, `Progress.module.css`, `Progress.test.tsx`
- Modify: `app/src/screens/Payouts.tsx` (export `PayoutForm({familyId, currency, kid})`, the form only; remove the screen), `app/src/routes.tsx` (tab `/progress` 📈 `nav.progress`; route `payouts` → `<Navigate to="/progress" replace/>`), i18n `progress.*`

**Interfaces:** Consumes Task 2 functions and Task 1 fields. Queries: invoices `where kidId==id, where status=='approved', orderBy createdAt desc, limit 400`; ledger `where kidId==id, orderBy at desc, limit 20*pages`.

- [ ] Tests: `weekly report` (seeded week: 2 approvals with a note, 1 last week → "2", "▲1", pillar counts, reason shown); `empty kid` (zeros, "Sin tareas esta semana"); `wallet running balance` (credit then payout → after values); `switching kid` (chip changes the report, wallet back to 20); `payout still recorded` from the screen; the previous-week button disabled at the current week.
- [ ] Implement in the card style of Inbox/Kids (kid chips with avatar or initial).
- [ ] Update the e2e main loop: approve with a comment, record the payout via `/progress`. Run `test:app` and `test:e2e`: PASS. Commit.

### Task 4: Ship
- [ ] typecheck, test:rules, test:app, test:e2e; screenshot Progreso; open the PR; after green CI, merge (the user asked to merge and deploy); watch the deploy; verify the live bundle has "Progreso".
