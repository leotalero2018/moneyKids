# Punishments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent can take money off a kid's spendable balance with a reason the kid sees and hears, and can return it.

**Architecture:** Two callables write two new append-only ledger entry types inside the same transaction that moves the balance, modelled on `functions/src/payout.ts`. The parent form and history live in Progreso's wallet. The kid side is one query over those entries, feeding a card on home and a list in Mis facturas.

**Tech Stack:** TypeScript, Firebase Functions v2, Firestore, React 18, react-i18next, Vitest + emulators, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-punishments-design.md`

## Global Constraints

- Only a parent of that family may punish or undo. Client writes to `ledger` and balances stay denied: `firestore.rules` does not change.
- `0 < amount ≤ spendableBalance`, whole minor units. Never touches savings, `mapSteps`, avatars, invoices or "earned".
- Note: at most 500 characters; required (after trim) for reason `other`.
- Ledger entries are never edited or deleted.
- Every string in both `app/src/i18n/es.json` and `en.json`. No sad pig, red alarm, or punishment counter.
- Reasons, fixed, in this order (id · picture · parent label · kid clause):
  `hit` 👊 Pegó · porque pegaste | `shout` 🗣️ Gritó · porque gritaste | `mess` 🧸 No recogió · porque no recogiste | `ignored` 🙉 No hizo caso · porque no hiciste caso | `lie` 🤥 Dijo mentiras · porque dijiste mentiras | `other` ✏️ Otro · (no clause; the note says it)
- Commits end with the session's `Co-Authored-By` and `Claude-Session` lines. Do not push or merge without the user's go-ahead.

## Review Focus

1. Connection drops after the server took the money, and the parent taps again, or cancels and re-enters the same thing: charged once. (Task 3)
2. The kid's balance drops while the confirmation is open (another parent pays out): refused with "no alcanza", nothing taken. (Task 3)
3. The kid first opens the updated app after being punished, with no "seen" record yet: the card must still show. (Task 4)
4. The welcome line or an approval celebration talks over the card: one voice at a time, celebration first. (Task 4)
5. A punishment whose reason this app version does not know (older phone): shows amount and note, never a raw key or a crash. (Task 4)

## Decisions made in this plan

- "Older" punishments on a new device means **more than 7 days old**. A silent first-run baseline, as celebrations use, would hide a fresh punishment.
- The kid's card shows the **current** balance ("Ahora tienes"), because other movements may have landed since.
- The new form's card is labelled `Quitar dinero`, without the kid's name: existing tests and e2e find the payout card with `getByRole('group', { name: /Mia/ })`, which must stay unique.
- The kid query uses `kidId ==` and `type in`, sorted on the phone: equality-only filters need no composite index.

---

### Task 1: The server takes and returns the money

**Files:**
- Create: `packages/shared/src/punishment.ts`, `packages/shared/src/punishment.test.ts`, `functions/src/punishment.ts`, `functions/src/punishment.test.ts`
- Modify: `packages/shared/src/index.ts`, `functions/src/index.ts`, `functions/scripts/deploy-contract.mjs`
- Test: also the ledger block in `packages/rules-tests/src`

**Interfaces — Produces:**
```ts
// @money-kids/shared
export const PUNISH_REASONS = ['hit', 'shout', 'mess', 'ignored', 'lie', 'other'] as const;
export type PunishReason = (typeof PUNISH_REASONS)[number];
export function validatePunishReason(value: unknown): PunishReason; // throws Error(/reason/)
// functions/src/punishment.ts
export function punishKidCore(db: Firestore, auth: CallerAuth | undefined, data: {
  familyId: string; kidId: string; amount: number; reason: PunishReason; note: string; requestId: string;
}): Promise<void>;
export function undoPunishmentCore(db: Firestore, auth: CallerAuth | undefined, data: {
  familyId: string; punishmentId: string;
}): Promise<void>;
```
Callables: `punishKid`, `undoPunishment`. Ledger documents:
- `punishment_{requestId}`: `{ kidId, type: 'punishment', balance: 'spendable', amount, reason, note, createdBy, at }`
- `undo_{punishmentId}`: `{ kidId, type: 'punishment-undo', balance: 'spendable', amount, undoes: punishmentId, createdBy, at }`

- [ ] **Step 1: Write the failing tests.** Seed as `payout.test.ts` does (k1: spendable 7000, savings 2000), plus `mapSteps: 3` and a second parent `p2`.

| Test | Assert |
|---|---|
| takes the money and records why | punish 3000 `hit` → spendable 4000, savings 2000, mapSteps 3; entry has every field above |
| same request twice takes it once | spendable 4000; same id with a different amount, reason, note or parent → `/mismatch/i` |
| refuses amounts 0, −5, 1.5, 7001 | rejects `/amount/i` or `/exceeds/i`; spendable 7000, no ledger entry |
| takes exactly the whole balance | 7000 → 0 |
| refuses an unknown or missing reason | `/reason/` |
| `other` needs a note | note `''` and `'   '` → `/note/`; `'Rompió el vaso'` accepted; 501 characters refused |
| only a parent of this family | kid token, signed out, and a real parent of `fam2` → rejected, for both functions |
| malformed ids | `requestId: '../credit_inv1'`, `kidId: 'k1/../k2'`, `punishmentId: 'a/b'` → rejected |
| undo returns it once, by either parent | p2 undoes → 7000; again → resolves, still 7000 |
| two parents undo at the same moment | `Promise.all` of both → 7000, one `undo_` entry |
| undo refuses anything else | `credit_inv1`, `payout_req-0001`, and an undo entry → `failed-precondition`; a missing id → `not-found` |

Rules tests: a parent and a kid each fail to create a `punishment` ledger entry; a kid can list their own with `kidId ==` and `type in ['punishment', 'punishment-undo']`, and not a sibling's.

- [ ] **Step 2: Run them.** `npm test -w @money-kids/shared; npm run test:functions`. Expected: FAIL, module not found. (Rules tests pass already; they pin that the rules need no change.)
- [ ] **Step 3: Implement.** Follow `recordPayoutCore`: validate through `checked`, authorize, then one transaction that reads before it writes. An existing `undo_` document means success with no write. Add both names to `index.ts` and `EXPECTED_CALLABLES`.
- [ ] **Step 4: Run** the two commands above, `npm run test:rules`, `npm run test:staging`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(functions): take money away as a punishment, and return it`

### Task 2: The wallet tells the truth, and returns the money

**Files:**
- Create: `app/src/lib/punishments.ts`, `app/src/components/PunishmentUndo.tsx`
- Modify: `app/src/lib/progress.ts`, `app/src/lib/callables.ts`, `app/src/screens/Progress.tsx`, both i18n files
- Test: `app/src/lib/progress.test.ts`, `app/src/screens/Progress.test.tsx`

**Interfaces**
- Consumes: the callables and entry shapes from Task 1.
- Produces:
```ts
// lib/progress.ts — LedgerRow gains: reason?: string; undoes?: string; createdBy?: string
export function isMoneyOut(type: string): boolean; // 'payout' | 'punishment'
// lib/punishments.ts
export const REASON_PICTURE: Record<PunishReason, string>;
export function knownReason(reason: unknown): PunishReason | null;
// lib/callables.ts: punishKid, undoPunishment, typed with Task 1's request shapes, returning void
// PunishmentUndo props: { familyId: string; punishmentId: string; amount: number; kidName: string }
```

- [ ] **Step 1: Write the failing tests.**
  - `progress.test.ts`: rows newest first `punishment-undo 2000`, `punishment 2000`, `credit 4000`, with spendable 4000 today → `after` is `4000, 2000, 4000`.
  - `Progress.test.tsx`:
    - a seeded `punishment` (`hit`, note `Pídele perdón`, 2000, createdBy the signed-in parent) renders in its `entry-` row: `Castigo: pegó — Pídele perdón`, `−`, `Leo`, and a `Devolver` button; `stat-earned` is unchanged by it.
    - Devolver → `¿Devolver $ 2.000 a Mia?` → `Sí, devolver`: spendable rises by 2000, a `Castigo devuelto` row with `+` appears, and the original says `Devuelto` with no button.
    - `Cancelar` changes nothing.
- [ ] **Step 2: Run** `npm run test:app`. Expected: the new tests FAIL (the row shows `+` and a raw key).
- [ ] **Step 3: Implement.** Replace all the `e.type === 'payout'` sign checks with `isMoneyOut`. Parent names come from a `families/{familyId}/members` query and show on the two new types only. A row is returned when a loaded row's `undoes` equals its id; the undo is always newer, so it is always loaded with it.
- [ ] **Step 4: Run** `npm run test:app` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): punishments in the wallet history, with a way to return them`

### Task 3: The parent's form

**Files:**
- Create: `app/src/screens/PunishForm.tsx`, `app/src/screens/PunishForm.module.css`, `app/src/screens/PunishForm.test.tsx`
- Modify: `app/src/screens/Progress.tsx` (directly below `PayoutForm`), both i18n files

**Interfaces**
- Consumes: `REASON_PICTURE`, `callables(fb).punishKid`, `PayoutKid`, `parseAmountInput`, `callableErrorKey`, `useBusy`.
- Produces: `PunishForm({ familyId, currency, kid }: { familyId: string; currency: string; kid: PayoutKid })`.

Copy: title `Quitar dinero`; heading `Quitar dinero a {{name}}`; `¿Qué pasó?`; `¿Cuánto?`; `Nota para {{name}} (opcional)`, or `Cuéntale qué pasó` when the reason is `other`; confirmation `¿Quitar {{amount}} a {{name}}? Pasará de {{before}} a {{after}}.`; `Sí, quitar`; `Cancelar`; errors `Elige qué pasó.`, `Escribe qué pasó.`, `No alcanza: {{name}} tiene {{amount}} para gastar.`; nothing to spend: `{{name}} no tiene dinero para gastar.`

- [ ] **Step 1: Write the failing tests** (kid Mia, spendable 7000):
  - pick `Pegó`, 2000, submit → the confirmation shows `7.000` and `5.000` and the server balance is still 7000; `Sí, quitar` → 5000, and the form is cleared
  - `Cancelar` → nothing taken, what was typed is kept
  - no reason, `Otro` with no note, `abc`, and 9999 → each shows its own message and no confirmation
  - spendable 0 → the empty message, and the submit button is disabled
  - **Review Focus 1:** `punishKid` mocked to call through and then reject with `unavailable`: confirm, see the error, cancel, submit the same again and confirm → one ledger entry, balance 5000
  - **Review Focus 2:** with the confirmation open, seed spendable 1000, confirm → `No alcanza`, balance 1000
- [ ] **Step 2: Run** `npm run test:app`. Expected: FAIL, no such module.
- [ ] **Step 3: Implement.** Reasons are a `radiogroup` of big buttons. One request id per kid is kept until we know what happened to it (at most 10 minutes), whatever is edited meanwhile. (Changed after review: an id per payload charged twice when the note was edited after a lost answer.) If the server says that request was already done, the form says so instead of showing a fresh success.
- [ ] **Step 4: Run** `npm run test:app` and `npm run typecheck`. Expected: PASS, including the untouched `Payouts.test.tsx`.
- [ ] **Step 5: Commit** `feat(app): parents can take money away, with a reason and a confirmation`

### Task 4: The kid's card

**Files:**
- Create: `app/src/kid/seenIds.ts`, `app/src/kid/usePunishmentNotice.ts`, `app/src/components/PunishmentCard.tsx` + `.module.css`, and tests for the hook and card
- Modify: `app/src/kid/useApprovalCelebration.ts` (use `seenIds.ts`; no behaviour change), `app/src/screens/kid/KidHome.tsx`, `app/src/lib/punishments.ts`, both i18n files
- Test: also `app/src/screens/kid/KidHome.test.tsx`

**Interfaces — Produces:**
```ts
// lib/punishments.ts
export interface PunishmentEntry {
  id: string; type: 'punishment' | 'punishment-undo'; amount: number; at: Date;
  reason?: string; note?: string; undoes?: string;
}
export function nextNotice(entries: PunishmentEntry[], seen: string[]): PunishmentEntry | null;
// kid/seenIds.ts: readSeen(key): string[] | 'none' | 'error';  writeSeen(key, ids): void
// kid/usePunishmentNotice.ts
export function usePunishments(familyId: string | null, kidId: string | null):
  { entries: PunishmentEntry[]; loading: boolean; error: Error | null; fromCache: boolean };
export function usePunishmentNotice(familyId: string | null, kidId: string | null):
  { notice: PunishmentEntry | null; loading: boolean; dismiss(): void };
// PunishmentCard props: { entry: PunishmentEntry; balance: number; currency: string; autoSpeak: boolean; onDone(): void }
```
`nextNotice`: the oldest unseen entry, skipping a punishment that has been undone and an undo whose punishment was never seen.

Seen key: `mk.punishments.{familyId}.{kidId}`. With no key yet, wait for a server snapshot, then store as seen only the entries more than 7 days old. If storage throws, remember in memory, so a card still shows and still closes.

Copy: `Te quitaron {{amount}} porque pegaste.` (`Te quitaron {{amount}}.` for `other` or an unknown reason); the note in quotes; `Ahora tienes {{amount}}.`; `Entendido`; `Escuchar`; undo: 💚 `Te devolvieron {{amount}}.`

- [ ] **Step 1: Write the failing tests.**
  - `nextNotice`: oldest first; punished and undone while unseen → null; punishment seen, then undone → the undo; all seen → null
  - hook: no key, with entries 8 days and 1 day old → the recent one shows and the old one is stored as seen (**Review Focus 3**); dismissed stays dismissed after a remount; throwing storage → shows, then closes
  - card: text, note, picture and balance for each of the six reasons; reason `'xyz'` → amount and note, no `punish.` key on screen (**Review Focus 5**)
  - card voice, with `installFakeSpeech`: with `autoSpeak`, the sentence, note and balance are spoken once, not again on re-render, with the amount as words (`/2[.,]?000 pesos/`); `Escuchar` repeats it; no voice installed → no `Escuchar` button, text still there
  - KidHome `5-8`: a fresh punishment shows the card and speaks it, and `home_welcome` is not played over it; with an unseen approval too, the celebration comes first and the card speaks only after it closes (**Review Focus 4**)
  - KidHome `8-12` and `12-16`: the card shows and nothing is spoken by itself
- [ ] **Step 2: Run** `npm run test:app`. Expected: the new tests FAIL; the existing celebration tests PASS.
- [ ] **Step 3: Implement.** On home, hold `useNarration`'s `auto` until notices have loaded and there is none; the card waits while a celebration is pending. Speak when `canSpeak` first becomes true, since phones list voices late. Spoken money uses `Intl.NumberFormat` with `currencyDisplay: 'name'` and no forced decimals. `Escuchar` gets `READ_FIRST_OFF`; `Entendido` keeps the normal first-tap reading.
- [ ] **Step 4: Run** `npm run test:app` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): the kid sees and hears why money was taken`

### Task 5: The list in Mis facturas

**Files:**
- Create: `app/src/components/PunishmentList.tsx` + `.module.css`
- Modify: `app/src/screens/kid/KidInvoices.tsx`, both i18n files
- Test: `app/src/screens/kid/KidInvoices.test.tsx`

**Interfaces** — Consumes `usePunishments`, `REASON_PICTURE`, `knownReason`. Produces `PunishmentList({ familyId, kidId }: { familyId: string; kidId: string })`.

- [ ] **Step 1: Write the failing tests:** two punishments, one undone → section `Dinero que me quitaron` after the invoices, newest first, with picture, reason, note, date and amount, and `Te lo devolvieron` on the undone one; none → no heading at all; a sibling's never appears; a kid with no invoices but one punishment sees both the empty state and the section.
- [ ] **Step 2: Run** `npm run test:app`. Expected: FAIL.
- [ ] **Step 3: Implement.** No totals or counts. A failed read shows `ErrorBanner` in the section only, never in place of the invoices.
- [ ] **Step 4: Run** `npm run test:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): past punishments stay listed for the kid`

### Task 6: Guide, whole loop, and a look at it

**Files:**
- Create: `e2e/punishment.spec.ts`
- Modify: `app/src/lib/guideContent.ts` (the `money` section in both languages)

- [ ] **Step 1: Update the guide.** Balances change when an invoice is approved, a payout is recorded, "o al quitar dinero por un castigo" / "or money is taken away as a punishment". Add one paragraph: where it is, that the kid sees the reason, that it never touches savings or the map, that Devolver returns it, and the advice to wait until you are calm.
- [ ] **Step 2: Write the e2e test:** parent creates a family and kid; kid earns 5000 through the normal loop; parent takes 2000 for `Pegó`; the kid's home shows the card and `3.000`; `Entendido` closes it and a reload does not bring it back; parent presses Devolver; the kid sees `Te devolvieron` and `5.000`.
- [ ] **Step 3: Run everything:** `npm run typecheck && npm test -w @money-kids/shared && npm run test:rules && npm run test:functions && npm run test:staging && npm run test:app && npm run test:e2e`. Expected: all PASS.
- [ ] **Step 4: Look at it** in a real browser at phone size: the form and its confirmation, and the kid's card in all three age modes, in Spanish and English. Nothing overflows with a 500-character note or a $ 1.000.000 amount.
- [ ] **Step 5: Commit** `docs(app): guide explains punishments; e2e for the whole loop`

## After a production deploy (only when the user approves one)

- The deploy's access check must list `punishKid` and `undoPunishment` as invokable.
- Open Mis facturas as a kid on the live site once: the emulator does not enforce indexes, so this is what proves the kid query needs none.
