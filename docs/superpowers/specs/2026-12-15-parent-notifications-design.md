# Parent notifications: design

Status: waiting for approval

## Intent

When a kid sends an invoice for review, the parents' phones show a
notification, even with Money Kids closed. Tapping it opens that invoice.
Today the only signal is the number on the inbox tab, seen only with the app
open.

**Decided by Leonardo:** notify every time an invoice is sent for review;
deliver it as a phone notification.

## Goals

- Every send notifies every parent in the family who turned notifications on:
  first send, resend after taking it back, and reply after "más detalles" or a
  counter-offer.
- Tapping opens `/invoice/<id>`.
- Turning it on takes one tap plus the phone's own permission prompt.

## Not included

- Reminders for invoices that sit waiting, quiet hours, email, WhatsApp.
- Notifications for kids, or for parents about anything else.

## Must not happen

- A failed notification blocks or undoes a kid's send.
- The permission prompt appears without the parent tapping a button.
- A kid can read a parent's device list or turn notifications on or off.

## Approaches

1. **Phone notification through Firebase (chosen).** Free, no new company.
   Each parent turns it on per phone; iPhone needs the installed app.
2. Email. Nothing to turn on, but easy to miss, and an email service would
   receive family addresses and invoice details.
3. Both. Reaches everyone, but is the most to build and still needs the email
   service.

## What the parent sees

Notification, in the family's language:

    🐷 Money Kids
    Mia te envió una factura
    Lee un libro · $ 5.000

Inbox card, until turned on or dismissed on this phone:

    🔔 Entérate cuando te envíen una factura
    [ Activar notificaciones ]   [ Ahora no ]

Ajustes has a "Notificaciones" card that is always there:

| This phone | The card shows |
|---|---|
| Off | Activar notificaciones |
| On | Activadas en este teléfono, and Desactivar |
| Blocked in the phone's settings | How to allow them again |
| iPhone, app not installed | How to add it to the home screen |
| Not supported | Este teléfono no admite notificaciones |

## How it works

- **Trigger.** Each send already writes a permanent event
  (`families/{f}/invoices/{i}/events/e{n}` with `to: 'sent'`). A new server
  function reacts to it, like the existing `onHelperTurn`. The send code in the
  kid app does not change. An invoice sent offline notifies once it syncs.
- **Still waiting?** The function reads the invoice first and stays silent if it
  is gone or no longer `sent` (taken back, deleted, already answered).
- **Devices.** Each phone's address is stored under its parent's member record,
  readable and writable only by that parent. The member record itself is
  readable by kids, so addresses do not go in it. Addresses the push service
  reports as dead are deleted.
- **No duplicates.** The server may run a trigger twice. Notifications are
  grouped by invoice, so a repeat or a resend replaces the earlier one.
- **On the phone.** The app's existing background worker gains a small script
  that shows the notification and handles the tap. The existing offline and
  auto-update behaviour stays as it is.
- **Shared phone.** The notification still shows. If a PIN is set and the phone
  is in the kid's view, tapping it reaches the existing PIN screen first, then
  the invoice. With no PIN, it opens directly, as any parent address does today.

## Setup in production

Public values from the Firebase console (app id, sender id, web push key), added
as GitHub secrets and to the deploy workflow. The server account must be allowed
to send messages; `scripts/check-prod-iam.sh` gains that check, because a missing
grant would fail silently.

## Testing

- Server: sends for each route into `sent`; silent when taken back, deleted or
  answered; all parents and all their phones; dead addresses removed; a failed
  send throws nothing at the kid.
- Rules: a parent manages only their own devices; kids and other families cannot
  read or write them.
- App: every row of the Ajustes table; the inbox card and its dismissal.
- Real phones, before calling it done: one Android and one installed iPhone, app
  closed, tap opens the invoice. Automated tests cannot prove delivery.

## Calls made while writing this (correct any of them)

- No reminders in this version.
- The kid's name, activity and amount show on the lock screen.
- A notification appears even if the app is already open.
- "Ahora no" hides the inbox card for good on that phone; Ajustes keeps it.

## Left to the builder

File names, exact storage shape, exact wording in both languages, and the icon.
