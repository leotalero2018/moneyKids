# Weekly progress for parents ("📈 Progreso")

## Why
Parents want a professional weekly check-in per kid: what the kid did and
learned, why it was good, whether they are improving, how many tasks they
finished, and the full wallet history. Today the parent only sees pending
invoices and a 10-line ledger in Pagos, and an approval carries no reason.

## Goals
- A weekly report per kid, read top to bottom in about a minute.
- An optional comment when approving ("why it was good"), shown to the parent
  in the report and to the kid on the approved invoice.
- The full wallet history with a running balance; recording a payout stays.

## Non-goals
- No emailed or scheduled reports (approach C, possible later on top of this).
- No charts library; the trend is a small hand-drawn bar row.
- No change for the kid app beyond showing the approval comment.

## Anti-goals
- Must not lose the payout flow: "Registrar pago" stays one tap from the kid.
- Must not add reads that grow without bound per page view (all queries are
  per kid, bounded by time or `limit`).

## Approaches (picked: A)
- **A. A "📈 Progreso" tab replacing "Pagos"** — kid picker, weekly report,
  wallet history with the payout form inside. Keeps five tabs. Picked.
- B. A summary card on the Facturas inbox plus a detail page — crowds the inbox.
- C. A server job writing weekly reports (and email) — more infrastructure
  than one family's data needs; can be layered on A later.

## The design
**Tab:** `/progress` with icon 📈 and label "Progreso" replaces `/payouts`
(old `/payouts` redirects there). Kid chips at the top (character or initial
+ name); the first kid is selected.

**Week:** Monday to Sunday in the device's time zone, with ‹ › to move between
weeks (not past the current one). Each section is for the selected week:
1. **Resumen:** tasks done (approved invoices), with ▲/▼ vs the previous week;
   earned (gross approved), sent to savings; current balances.
2. **Lo que aprendió:** count per pillar (🧠 💪 🌈 ❤️), then one line per
   approved invoice: activity icon + title, amount, and the reason (approval
   comment, else the counter-offer note, else nothing).
3. **Últimas 8 semanas:** one bar per week of tasks done, this week highlighted,
   with the total count over the 8 weeks.
4. **Billetera:** every ledger entry for the kid, newest first, with date,
   type (Factura aprobada / A ahorro / Pago), signed amount, and the spendable
   balance after it; "Ver más" pages by 20. The existing payout form sits at
   the top of this section.

**When an invoice counts:** its approval time. New approvals store
`approvedAt` (server time). Older approved invoices take the `at` of their
`credit_<id>` / `savings_<id>` ledger entry, else their `createdAt`.

**Approval comment:**
- `approveInvoice` accepts an optional `note` (trimmed, ≤ 500 chars, same rule
  as return/counter notes); it is stored as `approvalNote` on the invoice and
  as `note` on the approval event.
- The review screen's "Mensaje para el niño" box is sent with Aprobar too (it
  is already sent with Devolver / Otro monto). The hint under it says so.
- Kid "Mis facturas": an approved invoice shows the comment with 💬.

**Data reads per view:** approved invoices of the kid since 8 weeks before the
selected week (one query: `kidId`, `status == approved`), the kid's ledger
(paged, 20 at a time), activities (already loaded elsewhere). Any composite
index the queries need is added to `firestore.indexes.json`.

## Left to the builder
- Exact copy (Spanish and English) and layout spacing, in the app's existing
  card style.
- Whether the payout form opens collapsed.
- The sign convention for payout entries comes from the existing ledger code.

## Tests
- Callable: approval with a note stores it; an over-long note is rejected;
  no note still works.
- Week math (Monday start, previous-week delta, 8-week buckets) as unit tests.
- Progreso screen: summary numbers, pillar counts, reasons, wallet running
  balance, payout still recorded.
- e2e: the main loop approves with a comment and records the payout from
  Progreso.
