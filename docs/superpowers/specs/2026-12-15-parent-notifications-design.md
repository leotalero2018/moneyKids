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

### Trigger and the "still waiting" check

Each send already writes a permanent event
(`families/{f}/invoices/{i}/events/e{n}` with `to: 'sent'`). A new server
function reacts to it, like the existing `onHelperTurn`. The send code in the
kid app does not change. An invoice sent offline notifies once it syncs.

Event `e{n}` notifies only if the invoice still exists, its status is `sent`,
**and its `eventCount` equals `n`**. Status alone is not enough: if `e1` runs
late, after a return (`e2`) and a resend (`e3`), the status is `sent` again and
`e1` would notify alongside `e3`.

### Delivery: at least once, best effort

Triggers can run more than once, and push cannot be made exactly-once. The aim is
that repeats are rare and harmless.

- One server-only record per target:
  `notificationDeliveries/{familyId}_{invoiceId}_e{n}_{deviceId}`, holding
  `state` (`sending`, `sent`, `gone`), `attempts`, `leaseUntil`, `updatedAt` and
  `expiresAt`. No names, amounts or tokens. No client can read or write it.
- A run claims a target in a transaction before sending. `sent` and `gone` are
  skipped. A live lease held by another run is left alone and counts as
  unfinished. An expired lease can be claimed again.
- Temporary failures release the claim. The function has retries on and fails
  while any target is unfinished, so only those targets are tried again.
  It re-checks the invoice each time and gives up one hour after the event.
- **Known gap:** if the server stops after the push is accepted but before
  `sent` is saved, that phone can be notified twice.
- The notification's tag is `{invoiceId}-e{n}`. Repeats of one event collapse
  into one notification; a resend is a new event, so it alerts again.
- Records expire after 30 days through a Firestore TTL policy on `expiresAt`.

### Devices

`families/{f}/members/{parentUid}/devices/{deviceId}`

| Field | Rule |
|---|---|
| `token` | string, 1 to 4096 characters |
| `createdAt` | server time, cannot change later |
| `updatedAt` | server time on every write |

- `deviceId` is a random UUID made once per phone and kept on it. The rules check
  its format and allow no other fields.
- The member rule does not reach subcollections, so this needs its own rule: only
  the parent whose uid is `{parentUid}`, and who belongs to the family, may read,
  create, update or delete. Kids, the other parent and other families are denied.
  The server reads all of them.
- **Cap: 10 phones per parent.** Rules cannot count documents, so the server
  enforces it when sending: it uses the 10 most recently updated and deletes the
  rest.
- If one phone is registered under two parents, it is notified once per event.

### Token lifecycle

- **Turn on:** ask permission on the tap, get a token, save the device record.
- **Refresh:** on every parent app start and when Ajustes opens, if notifications
  are on and still allowed, ask Firebase for the token again and write it to the
  same `deviceId`. A changed token replaces the old one.
- **Permission removed in the phone's settings:** the next app start deletes the
  device record, and Ajustes shows "blocked".
- **Turn off:** delete the device record first, then the token. If the record
  cannot be deleted, show an error and stay "on".
- **Server cleanup:** delete a device only when Firebase says the token is not
  registered or is malformed, and only if the record still holds that same token.
  Any other failure keeps the device.

### On the phone

The service worker is generated by `vite-plugin-pwa`; there is no hand-written
one. It stays generated, so offline and auto-update do not change:

- Workbox's `importScripts` option loads a new `push-sw.js`, which is excluded
  from the precache list.
- The page passes that worker's registration to Firebase's
  `getToken({ serviceWorkerRegistration, vapidKey })`, so Firebase does not
  register a second worker.
- `push-sw.js` handles `push` and `notificationclick` itself and does not load
  the Firebase messaging worker code. Messages are data-only.
- That is also what makes notifications show with the app open: the `push` event
  always reaches this handler. Firebase's own worker would instead pass the
  message to the page and need `onMessage`. The page must not add an `onMessage`
  notification as well.

A custom bundled worker was considered. It would mean rewriting the offline and
update behaviour by hand for no gain here.

### Privacy

- The notification text holds the kid's name, the activity and the amount. It is
  visible on the lock screen and passes through Firebase and the phone's push
  service (Google, Apple or Mozilla).
- The message carries `title`, `body`, `invoiceId` and `tag`, nothing else. The
  link is built on the phone from `invoiceId` only, after checking its format.
- Server logs never contain the text or tokens.

### Shared phone

The notification still shows. If a PIN is set and the phone is in the kid's view,
tapping it reaches the existing PIN screen first, then the invoice. With no PIN,
it opens directly, as any parent address does today.

## Setup in production

Public values from the Firebase console (app id, sender id, web push key), added
as GitHub secrets and to the deploy workflow. The server account must be allowed
to send messages; `scripts/check-prod-iam.sh` gains that check, because a missing
grant would fail silently.

## Testing

- Server, when to send: each route into `sent`; silent when taken back, deleted
  or answered; a late `e1` after `e3` sends nothing.
- Server, delivery: the same event twice sends once; a temporary failure retries
  only the unfinished phone; an expired lease is reclaimed; a resend notifies
  again; it stops after one hour.
- Server, devices: all parents and all their phones; the 10-phone cap; dead
  tokens removed, other failures keep the device; a token replaced mid-send is
  not deleted.
- Rules: a parent manages only their own devices, with only the allowed fields;
  kids, the other parent and other families are denied; nobody can reach
  `notificationDeliveries`.
- Worker: shows with the app open and closed; a malformed `invoiceId` opens the
  inbox; the built worker loads `push-sw.js`.
- App: token refresh on start; permission removed; failed turn-off.
- App: every row of the Ajustes table; the inbox card and its dismissal.
- Real phones, before calling it done: one Android and one installed iPhone, app
  closed, tap opens the invoice. Automated tests cannot prove delivery.

## Calls made while writing this (correct any of them)

- No reminders in this version.
- The kid's name, activity and amount show on the lock screen.
- A notification appears even if the app is already open.
- 10 phones per parent, one hour of retries, 30 days of delivery records.
- "Ahora no" hides the inbox card for good on that phone; Ajustes keeps it.

## Left to the builder

File names, exact wording in both languages, and the icon.
