# Share an invoice by WhatsApp: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** A parent sends the other parent a WhatsApp message with a link to an invoice waiting for review.

**Architecture:** A pure function builds the `wa.me` address; a small component decides whether to show the link and is placed on the review page. No server, rules or dependency changes.

**Spec:** docs/superpowers/specs/2026-12-15-share-whatsapp-design.md

## Global Constraints

- Shown only while the invoice is `sent` and the family has another parent.
- Message in the family's language; title cut to 80 characters; link is `<origin>/invoice/<id>`.
- Money goes through `formatMinor`. Every string exists in es and en.

## Review Focus

1. A title with `&`, `#`, `%`, emoji or line breaks: arrives whole, on one line.
2. The app's language differs from the family's: the message follows the family.
3. The list of parents is loading or fails: no button, and the page still works.
4. The invoice is answered while the page is open: the button goes away.
5. The kid's name has not loaded: no message with a hole in it.

### Task 1: The message and the button

**Files:**
- Create: `app/src/lib/shareInvoice.ts`, `app/src/lib/shareInvoice.test.ts`
- Create: `app/src/components/ShareInvoice.tsx`, `app/src/components/ShareInvoice.module.css`
- Modify: `app/src/screens/InvoiceDetail.tsx`, `app/src/screens/InvoiceDetail.test.tsx`, `app/src/i18n/{es,en}.json`, `app/src/lib/guideContent.ts`

**Interfaces:**
- `whatsappLink(i: { kidName: string; title: string; amount: number; currency: string; language: Language; origin: string; invoiceId: string }): string`
- `<ShareInvoice invoiceId kidName title amount />`, reads the family from `useSession`.

- [ ] Write the tests for both files; run them; expected: FAIL (missing module, missing link)
- [ ] Implement; run them; expected: PASS
- [ ] Look at the page in a real browser
- [ ] Full app suite, typecheck and e2e; commit
