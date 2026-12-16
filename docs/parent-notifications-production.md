# Parent notifications: production checklist

A parent's phone is told when a kid sends an invoice. Design:
[`superpowers/specs/2026-12-15-parent-notifications-design.md`](superpowers/specs/2026-12-15-parent-notifications-design.md).

Without the three keys below the feature is off: no inbox card, and Ajustes says
notifications are not supported. Merging before the keys exist is safe.

## Turning it on

1. **App id and sender id.** Firebase console, project `opsix-kids-money`,
   ⚙️ Project settings → General → Your apps → the web app: `appId` and
   `messagingSenderId`.
2. **Web push key.** Project settings → Cloud Messaging → Web configuration →
   Web Push certificates → Generate key pair. Copy the public "Key pair" value.
   Do not replace it later: every phone would have to be registered again.
3. **Save the three as repo secrets.** Each command asks for the value:

   ```bash
   gh secret set VITE_FB_APP_ID
   gh secret set VITE_FB_MESSAGING_SENDER_ID
   gh secret set VITE_FB_VAPID_KEY
   ```

   They are public values; secrets only keep them out of the repo.
4. **Deploy:** merge to `main`, or run the Deploy workflow by hand. The last step
   checks that the server may send messages and prints the fix if it may not.
   That check failing does not undo the deploy.

## Checks on real phones

Automated tests cannot prove that a notification arrives. Do these on one Android
and on one iPhone with the app on its home screen (iOS 16.4 or later):

- [ ] Ajustes → Activar notificaciones → the phone asks → "Activadas".
- [ ] App closed: a kid sends an invoice; the notification shows the right name,
      activity and amount, once.
- [ ] Tapping it opens that invoice.
- [ ] App in the background (not closed): the tap brings it forward on that
      invoice, with no second window.
- [ ] App open: it still shows.
- [ ] The parent returns the invoice and the kid resends it: it alerts again.
- [ ] PIN set and the phone in the kid's view: the tap asks for the PIN, then
      opens the invoice.
- [ ] Desactivar: the next invoice does not notify.

## If nothing arrives

- `(permission-timeout)` when turning it on: the browser never answered the
  permission request. Seen with the app installed from Samsung Internet 31 on a
  Galaxy S24 Ultra (Android 17): no question appears, even with notifications
  allowed in Android, and no code can get around it. Install the app from
  Chrome instead.
- `(phone-timeout)` when turning it on: the phone asked Google to register and
  got no answer in a minute. Usually the phone: VPN, ad blocker, a work network
  or Google Play Services. `(save-timeout)`: our database did not answer.
- "No se pudo cambiar" with any other code, with internet: our setup, not the
  phone. Check that the web push key matches
  the project, that the `fcm`, `firebaseinstallations` and `fcmregistrations`
  APIs are on, and that the web API key's restrictions (Google Cloud console →
  Credentials) allow the last two.
- Logs of the function `onInvoiceEvent`: `push failed, will retry` carries the
  reason code; `gave up notifying` means it failed for an hour. Names, amounts
  and tokens are never logged.
- `notificationDeliveries` in Firestore has one record per invoice event and
  phone: `sent` means the push service accepted it, so look at the phone's own
  settings next. No record means no phone was registered.

## Turning it off

Delete the `VITE_FB_VAPID_KEY` secret and run the Deploy workflow. That hides the
feature but phones already on keep getting notifications. To stop those too,
remove the `onInvoiceEvent` function.
