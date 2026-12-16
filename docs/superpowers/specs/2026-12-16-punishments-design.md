# Taking money away as a punishment — Design

**Date:** 2026-12-16
**Status:** Approved 2026-12-16

## What and why
A parent can take money off a kid's balance when the kid does something wrong,
always with a reason the kid sees. The kid should understand what they did and
that it has a cost, without feeling that everything they earned is at risk.
(The second sentence is our assumption: the request did not give a reason.)

Today a balance only goes down through a **Pago**. Using that for a punishment
makes the history say the kid was paid, and the kid sees less money with no
explanation.

## Goals
- Quick for the parent: reason, amount, confirm.
- The kid learns why, at every age, including kids who cannot read.
- The history tells the truth: punishment, reason, amount, date, which parent.
- A mistake can be undone.

## Non-goals
- House rules agreed in advance, and earning the money back (both can be added
  later on top of this).
- Debt, recurring or scheduled punishments, taking from savings.
- A push notification for the kid or the other parent.

## Anti-goals (a failure even if it works)
- The kid sees less money and does not know why.
- It touches map steps, avatars, approved invoices or the weekly "earned" total.
- It shames: no sad sounds, red alarms, counters or rankings of punishments.
- The same tap takes the money twice.

## Approaches considered
- **A. One-off punishment — chosen.** Smallest, works for anything. Costs: the
  kid gets no warning, and it is easy to overdo when angry.
- **B. House rules with prices.** Fairer and predictable; needs setup and more
  screens, and does not cover surprises.
- **C. One-off with a way to earn it back.** Teaches the most; ties into
  approvals, the most sensitive path in the app.

## Parent: Progreso → wallet, below "Registrar pago"
```
Quitar dinero a Zoe            Tiene $ 12.000
¿Qué pasó?
 [👊 Pegó] [🗣️ Gritó] [🧸 No recogió]
 [🙉 No hizo caso] [🤥 Dijo mentiras] [✏️ Otro]
¿Cuánto?   [ 2.000 ]
Nota para Zoe (opcional)  [ ]
           [ Quitar dinero ]

  → ¿Quitar $ 2.000 a Zoe? Pasará de $ 12.000 a $ 10.000.
           [ Sí, quitar ]   [ Cancelar ]
```
- A reason is required. **Otro** makes the note required.
- The confirmation step is deliberate: a pause, with the result in numbers.
- With nothing to spend, the form says so and cannot be used.
- In **Movimientos**: `👊 Castigo: pegó — nota`, `−$ 2.000`, the parent's name,
  and **Devolver**. Devolver asks once, then adds its own row,
  `Castigo devuelto +$ 2.000`. The original row stays, marked as returned.

## Kid
A calm card at the top of the home screen until they tap **Entendido**:
```
        👊
Te quitaron $ 2.000 porque pegaste.
"Pídele perdón a tu hermano"
Ahora tienes $ 10.000.        [🔊]  [ Entendido ]
```
- **5–8:** big picture, read aloud with the phone's own voice, including the
  note. 🔊 repeats it. If the phone has no voice or is muted, the picture and
  text remain.
- **8–12 and 12–16:** same card as text, denser for teens, no automatic voice.
- Several at once: one card at a time, oldest first.
- If it is undone before the kid sees it, no card. If undone afterwards, a card
  says `Te devolvieron $ 2.000`.
- Afterwards they stay listed at the bottom of **Mis facturas**, under
  "Dinero que me quitaron", shown only when there are any.
- "Seen" is remembered per device, like the approval celebration. On a new
  device, punishments more than 7 days old go straight to the list.

## Money rules (enforced on the server)
- Two new callable functions: one to punish, one to undo. Only a parent of that
  family can call them. Phones still cannot write balances or the ledger.
- Punish: a whole amount, `0 < amount ≤ spendable balance`, checked in the same
  transaction that debits. Reason from the fixed list; note at most 500
  characters, required for "other".
- Each attempt carries a request id, as payouts do: a retry never charges twice,
  and reusing an id with different data is refused.
- Undo: returns exactly that amount to spendable, once only, by any parent in
  the family, with no time limit.
- Ledger entries are never edited or deleted. A punishment and its undo are two
  entries of new types, each with the acting parent and the server's time.
- The balance shown after each movement counts punishments as money out and
  undos as money in.

## Constraints
- Both functions must be added to the deploy contract
  (`functions/scripts/deploy-contract.mjs`), or the build refuses them.
- The kid's query must filter by their own `kidId`, as the rules require.
- Everything in Spanish and English. The in-app guide says balances change only
  on approvals and payouts: update it.
- A phone still on the old version would show a punishment as "+" in
  Movimientos until it updates. The balance itself is always right.

## Tests that matter
- Over-balance, zero, negative, a kid calling, another family's parent,
  malformed ids, a missing reason, "other" without a note: all refused, with
  the balance unchanged.
- Same request twice: one debit. Undo twice, or two parents at once: one credit.
- Map steps, invoices, savings and the week's "earned" are unchanged.
- Kid card in each age mode, undone before seen, new device, no phone voice.
- End to end: parent punishes → kid sees the card and new balance → parent
  undoes → the money is back.

## Left to the builder
Function and file names, exact layout and styling, and English wording.
