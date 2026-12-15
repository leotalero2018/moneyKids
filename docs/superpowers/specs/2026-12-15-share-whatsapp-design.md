# Share an invoice with the other parent by WhatsApp

Status: waiting for approval (2026-12-15)

## Why

One parent wants to ask the other parent in the family to review an invoice, in
the chat they already use.

## Approaches

1. **WhatsApp button (chosen).** Opens WhatsApp with the message ready; the
   parent picks the chat. Works on any phone. On an iPhone the link opens in
   Safari, so the first time the other parent signs in there.
2. The phone's share menu: any app, one more tap, does not say "WhatsApp".
3. A notification to the other parent: opens the installed app, but needs
   notifications on, and they already get one per invoice.

## What it does

On an invoice waiting for review, next to the reply, a **Compartir por
WhatsApp** button opens `https://wa.me/?text=…` with:

> 🐷 Mia envió una factura: Lee un libro · $ 5.000
> ¿La revisas tú?
> https://<this site>/invoice/<id>

- The other parent taps the link and lands on the invoice, where they can
  already accept it, return it or offer another amount. If needed they sign in
  or enter the PIN first, then continue to the invoice.
- If it was already reviewed, they see the result and no buttons, as today.

## Details (the builder's calls)

- Shown only while the invoice is `sent`, and only if the family has another
  parent. With one parent there is nobody to send it to.
- The message is in the family's language (es/en). The text is the same title
  the review page shows, cut to 80 characters.
- A normal link, so it works if pop-ups are blocked. Nothing is stored and the
  server is not involved.

## Privacy

The message carries the kid's name, the title and the amount, and passes
through WhatsApp. No photos or voice notes. The link holds only the invoice id
and gives no access: someone outside the family gets the sign-in page, and the
rules refuse them the invoice.

## Not included

Review without signing in, people outside the family, knowing whether the
message was sent or read, and sharing from the inbox list.

## Tests

- The link carries the right text and address, in Spanish and in English, with
  accents, `&` and emoji intact, and a long title cut.
- The button is hidden once reviewed, and with a single parent.
