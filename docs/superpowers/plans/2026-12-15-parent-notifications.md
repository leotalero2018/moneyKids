# Parent Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every time a kid sends an invoice for review, each parent phone with notifications on gets one that opens that invoice.

**Architecture:** A Firestore trigger on the invoice's `sent` event claims a delivery record per phone and sends a data-only message through Firebase Cloud Messaging. `push-sw.js`, loaded by the generated service worker, shows it and handles the tap. Parents turn it on per phone; the phone's token lives in a private `devices` subcollection.

**Tech Stack:** firebase 10.14 (`firebase/messaging`), firebase-admin 13.10, firebase-functions 7 (v2), vite-plugin-pwa 1.3 (Workbox `importScripts`), React 18, Vitest, Firebase emulators.

**Spec:** `docs/superpowers/specs/2026-12-15-parent-notifications-design.md`

## Global Constraints

- No new npm dependency. The kid app's send code does not change.
- Event `e{n}` notifies only if the invoice exists, `status === 'sent'` and `eventCount === n`.
- Message data is exactly `title`, `body`, `invoiceId`, `tag`. Tag is `{invoiceId}-e{n}`.
- Never log names, amounts, notification text or tokens. Log invoice id, event id and error code only.
- 10 phones per parent; lease 2 minutes; give up 1 hour after the event; delivery records expire after 30 days.
- Permission is requested only from a parent's tap, and it is the first call in the tap handler (Safari drops the tap after an `await`).
- Text in both `es.json` and `en.json`; notification text in `family.language` (`es-CO` / `en-US` for amounts).
- With `VITE_FB_VAPID_KEY` empty the feature reports `unsupported` and nothing else changes. That is the state in dev, tests and e2e.
- Verify with `npm run test:rules`, `npm run test:functions`, `npm run test:app`, `npm run typecheck`. They need the emulator ports free (8480, 9099, 5001, 9199); never stop another session's processes.
- Merging to `main` deploys to production. Do not merge without the user's go-ahead.

## Review Focus

1. A late event after a return and resend: only the newest event notifies (Task 2).
2. Permission turned off in the phone's settings: the next app start removes the phone and Ajustes says "blocked" (Task 4).
3. Two parents on one phone: one notification per event, and the second parent does not see "on" because the first turned it on (Tasks 2 and 4).
4. A malformed or empty push: the worker still shows a notification, because iPhones revoke push from apps that stay silent, and the tap opens the inbox (Task 3).
5. A very long description: the body is cut to 80 characters, so the message stays under the push size limit (Task 2).

---

### Task 1: Rules and record expiry

**Files:**
- Modify: `firestore.rules` (inside `match /members/{memberId}`, and a top-level match beside the final deny)
- Modify: `firestore.indexes.json` (`fieldOverrides`)
- Test: `packages/rules-tests/src/devices.test.ts`

**Interfaces:**
- Produces: `families/{f}/members/{parentUid}/devices/{deviceId}` with `{ token, createdAt, updatedAt }`; server-only `notificationDeliveries/{id}`.

- [ ] **Step 1: Write the failing tests**, seeded like `helper.test.ts` with fam1 parents `p1` and `p2`, kid `k1`, and fam2 parent `p3`. `ID = '3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b'`, `good = { token: 'tok', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.

| Test | Assertion |
|---|---|
| a parent manages their own phone | `p1` create, get, list, update `{ token: 'new', updatedAt: serverTimestamp() }`, delete: all succeed |
| nobody else can | `p2`, `p3` and kid `k1`: get, list, create, update, delete under `members/p1/devices` all fail |
| a kid cannot use their own uid as a member | kid create under `members/{kid uid}/devices/ID` fails |
| only the three fields | adding `name: 'x'` fails; leaving out `createdAt` fails |
| bounded token | `''`, a 4097-character string and `5` fail; 4096 characters succeeds |
| honest times | `createdAt` or `updatedAt` as `new Date(0)` fails; update changing `createdAt` fails; update without a fresh `updatedAt` fails |
| the id is a UUID | id `phone1` fails |
| deliveries are server-only | get and set on `notificationDeliveries/x` fail for `p1` and `k1` |

- [ ] **Step 2:** Run `npm run test:rules`. Expected: the "own phone" and 4096-character cases FAIL with permission denied; the rest pass because of the default deny.
- [ ] **Step 3: Add the rules.** Write requires `isFamilyParent() && memberId == request.auth.uid`; id matches `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`; create and update use `keys().hasOnly` and `hasAll` on the three fields. Add an explicit `allow read, write: if false` for `notificationDeliveries/{id}`.
- [ ] **Step 4: Add the expiry** to `fieldOverrides`: `{ "collectionGroup": "notificationDeliveries", "fieldPath": "expiresAt", "ttl": true, "indexes": [] }`.
- [ ] **Step 5:** Run `npm run test:rules`. Expected: all pass.
- [ ] **Step 6: Commit** `feat(rules): a parent's phones are theirs alone; delivery records are server-only`

---

### Task 2: Server sends the notification

**Files:**
- Create: `functions/src/notifyInvoiceSent.ts`, `functions/src/pushSender.ts`
- Modify: `functions/src/index.ts`, `functions/scripts/deploy-contract.mjs` (add `'onInvoiceEvent'` to `EXPECTED_CALLABLES`, keeping the order; update its comment)
- Test: `functions/src/notifyInvoiceSent.test.ts`, `functions/src/pushSender.test.ts`

**Interfaces:**
- Consumes: the paths from Task 1.
- Produces:

```ts
// notifyInvoiceSent.ts
export interface PushMessage { title: string; body: string; invoiceId: string; tag: string }
export type SendResult = 'sent' | 'gone' | 'retry';
export type SendPush = (token: string, message: PushMessage) => Promise<SendResult>;
export class NotificationsUnfinishedError extends Error {}
export async function notifyInvoiceSentCore(
  db: Firestore, send: SendPush,
  event: { familyId: string; invoiceId: string; eventId: string; to: string; at: Date },
  now: () => Date,
): Promise<{ sent: number; gone: number }>;

// pushSender.ts
export function fcmSender(messaging: Pick<Messaging, 'send'>): SendPush;
```

- [ ] **Step 1: Write the failing core tests**, set up like `helperFlag.test.ts`. Fixture: COP family in `es`, parents `p1` and `p2` with one phone each (tokens `t1`, `t2`), kid `k1` named `mia`, activity `act1` titled `Lee un libro`, invoice `inv1` `{ status: 'sent', eventCount: 1, requestedAmount: 5000, activityId: 'act1' }`. `send` is a `vi.fn`. Clear `notificationDeliveries` before each test.

| Test | Assertion |
|---|---|
| notifies every phone of every parent | `send` called for `t1` and `t2`; message equals `{ title: 'Mia te envió una factura', body: 'Lee un libro · $ 5.000', invoiceId: 'inv1', tag: 'inv1-e1' }` after turning ` ` into a space |
| English family | title `Mia sent you an invoice`, the activity's `titleEn` |
| no activity | body starts with the invoice description; a 1000-character one is cut to 80 characters ending in `…` |
| only sends count | `to: 'returned'`: no call |
| taken back, answered or deleted | status `draft`, status `approved`, no document: no call |
| late e1 after a resend | invoice at `eventCount: 3`: `e1` makes no call, `e3` notifies both |
| the same event twice | second run makes no call |
| a resend notifies again | `e1`, then `eventCount: 3` with `e3`: 4 calls, tags `inv1-e1` and `inv1-e3` |
| a temporary failure retries only that phone | `t2` returns `retry`: rejects with `NotificationsUnfinishedError`; next run calls only `t2` |
| a thrown send counts as `retry` | same result when `send` throws for `t2`; `t1` still sent |
| a live lease is left alone | record `sending`, `leaseUntil` in 1 minute: that phone is not called and the run rejects |
| an expired lease is reclaimed | `leaseUntil` 1 second ago: called, record becomes `sent` with `attempts` + 1 |
| gives up after an hour | `now` = event + 61 minutes: no call, resolves |
| a dead token is removed | `gone`: device deleted, record `gone`, resolves |
| a token replaced mid-send stays | `send` writes `t1b` to the device, then returns `gone`: device still there with `t1b` |
| ten phones per parent | 12 devices for `p1`: the 10 newest by `updatedAt` are called, the 2 oldest deleted |
| one phone under two parents | both have `t1`: one call |
| records hold nothing personal | keys are exactly `state, attempts, leaseUntil, updatedAt, expiresAt`; `expiresAt` is 30 days after `now` |

- [ ] **Step 2: Write the failing sender tests** with a fake `send`:
  - the message is `{ token, data: <the four fields>, webpush: { headers: { TTL: '86400', Urgency: 'high' } } }` and has no `notification` key;
  - code `messaging/registration-token-not-registered` or `messaging/invalid-registration-token` gives `gone`;
  - `messaging/invalid-argument`, `messaging/internal-error` and a plain `Error` give `retry`, and the logged text does not contain the token.
- [ ] **Step 3:** Run `npm run test:functions`. Expected: FAIL, modules not found.
- [ ] **Step 4: Implement both files.** Record id `{familyId}_{invoiceId}_{eventId}_{deviceId}`. For each phone: claim in a transaction, send outside it, then save the result; on `retry`, clear `leaseUntil`. Delete a dead device in a transaction that compares the token first. Format with `formatMinor` from `@money-kids/shared`. Capitalise each word of the kid's name as the app's `displayName` does. Finish every phone before throwing.
- [ ] **Step 5: Register the trigger** in `index.ts`: `onInvoiceEvent = onDocumentCreated({ document: 'families/{familyId}/invoices/{invoiceId}/events/{eventId}', retry: true }, …)`, with `at` from the event's `time`. When `FUNCTIONS_EMULATOR === 'true'`, the sender returns `'sent'` without contacting Google.
- [ ] **Step 6:** Run `npm run test:functions && npm run test:staging && npm run build:deploy -w @money-kids/functions && npm run typecheck`. Expected: all pass; the smoke test lists `onInvoiceEvent`.
- [ ] **Step 7: Commit** `feat(functions): notify parents' phones when an invoice is sent`

---

### Task 3: The phone shows it and opens the invoice

**Files:**
- Create: `app/public/push-sw.js`, `scripts/check-sw.mjs`
- Modify: `app/vite.config.ts` (`workbox.importScripts: ['push-sw.js']`; add `'push-sw.js'` to `globIgnores`), `firebase.json` (`no-cache` header for `/push-sw.js`), `.github/workflows/ci.yml` (run the check after "Build the app")
- Test: `app/src/notifications/pushSw.test.ts`

**Interfaces:**
- Consumes: the push payload `{ data: PushMessage }` from Task 2.

- [ ] **Step 1: Write the failing tests.** Read `public/push-sw.js` from disk, run it with a fake `self` that collects listeners, and await what is passed to `waitUntil`.

| Test | Assertion |
|---|---|
| shows the notification | `showNotification(title, { body, tag, icon: '/icon-192.png', data: { invoiceId } })` |
| shows it with the app open too | same call when `clients.matchAll` returns a visible window |
| an empty or non-JSON push still shows something | title `Money Kids`, `data.invoiceId` is `null` |
| a tap reuses the open window | window is focused and navigated to `/invoice/inv1`; `openWindow` not called |
| a tap with no window, or when `navigate` rejects | `openWindow('/invoice/inv1')` |
| a bad id goes to the inbox | `../kid`, `a/b`, `''` and `null` open `/inbox` |
| the tap closes the notification | `close` called |

- [ ] **Step 2:** Run `npx vitest run --root app src/notifications/pushSw.test.ts`. Expected: FAIL, file not found.
- [ ] **Step 3: Write `push-sw.js`** as plain JavaScript with no imports. Valid id: `/^[A-Za-z0-9_-]{1,64}$/`.
- [ ] **Step 4: Wire it up**, and write `check-sw.mjs`: exit 1 unless `app/dist/push-sw.js` exists, `app/dist/sw.js` contains `importScripts` with `push-sw.js`, and no precache entry has `push-sw.js` as its `url`.
- [ ] **Step 5:** Run the Step 2 command, then `npm run build:app && node scripts/check-sw.mjs`. Expected: PASS, exit 0.
- [ ] **Step 6: Commit** `feat(app): the service worker shows invoice notifications and opens them`

---

### Task 4: Turning a phone on, off and keeping it fresh

**Files:**
- Create: `app/src/notifications/pushClient.ts`, `app/src/notifications/notifications.ts`
- Modify: `app/src/firebase.ts` (config gains `appId` and `messagingSenderId` from `VITE_FB_APP_ID` and `VITE_FB_MESSAGING_SENDER_ID`, left out when empty)
- Test: `app/src/notifications/notifications.test.ts`

**Interfaces:**
- Consumes: the `devices` rules from Task 1.
- Produces:

```ts
// pushClient.ts: the only file that touches browser push APIs
export interface PushClient {
  configured(): boolean;                 // VITE_FB_VAPID_KEY is set
  supported(): Promise<boolean>;
  needsInstall(): boolean;               // iPhone or iPad, not opened from the home screen
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  getToken(): Promise<string>;
  deleteToken(): Promise<void>;
}
export const webPush: PushClient;

// notifications.ts
export type NotificationState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';
export interface Owner { familyId: string; uid: string }
export async function notificationState(push: PushClient, uid: string): Promise<NotificationState>;
export async function turnOn(db: Firestore, push: PushClient, owner: Owner): Promise<NotificationState>;
export async function turnOff(db: Firestore, push: PushClient, owner: Owner): Promise<void>;
export async function refresh(db: Firestore, push: PushClient, owner: Owner): Promise<void>;
export function promptDismissed(): boolean;
export function dismissPrompt(): void;
```

- [ ] **Step 1: Write the failing tests** against the emulator with a fake `PushClient`, a signed-in test parent and their family.

| Test | Assertion |
|---|---|
| states, in this order | not configured: `unsupported`; `needsInstall`: `needs-install`; not supported: `unsupported`; `denied`: `blocked`; on for this uid with `granted`: `on`; else `off` |
| on belongs to one parent | turned on for `uidA`: `notificationState(push, 'uidB')` is `off` |
| turn on saves the phone | one device doc with the token and a UUID id; returns `on` |
| permission is asked first | `requestPermission` is called synchronously, before `turnOn` first yields |
| permission refused | no document, no `getToken` call, returns `blocked` for `denied` and `off` for `default` |
| on, off, on keeps one id | the same `deviceId`, one document |
| a changed token replaces the old one | `refresh` with a new token: same doc, new `token`, same `createdAt` |
| refresh restores a removed phone | doc deleted by the server: `refresh` creates it again |
| refresh does nothing when off | no `getToken` call |
| permission removed later | `refresh` with `denied`: doc gone, state `blocked` |
| refresh never throws | `getToken` rejects: resolves, state still `on` |
| turn off | doc gone, then `deleteToken` called, state `off` |
| a failed turn-off stays on | the delete is refused: rejects, `deleteToken` not called, state `on` |
| a failed `deleteToken` is still off | resolves, state `off` |

- [ ] **Step 2:** Run `npm run test:app`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `notifications.ts`.** Keep `mk.notify.device`, `mk.notify.on` (the uid) and `mk.notify.dismissed` through `kv()`. Read the document from the server before writing, to choose between create and update: the rules refuse an update to a missing document.
- [ ] **Step 4: Implement `pushClient.ts`.** Load `firebase/messaging` with a dynamic import so the kid app does not download it. Use `parentFb.app`. `getToken` passes `{ vapidKey, serviceWorkerRegistration }` from `navigator.serviceWorker.ready`, failing after 10 seconds. Do not call `onMessage`.
- [ ] **Step 5:** Run `npm run test:app && npm run typecheck`. Expected: all pass.
- [ ] **Step 6: Commit** `feat(app): register, refresh and remove a parent's phone for notifications`

---

### Task 5: What the parent sees

**Files:**
- Create: `app/src/components/NotificationSettings.tsx`, `app/src/components/NotificationPrompt.tsx`
- Modify: `app/src/screens/Settings.tsx` (card after the PIN card), `app/src/screens/Inbox.tsx` (under the `h1`), `app/src/App.tsx` (`ParentShell` calls `refresh` once on start), `app/src/i18n/es.json`, `app/src/i18n/en.json`, `app/src/lib/guideContent.ts` (one item in `safety`, both languages)
- Test: `app/src/components/NotificationSettings.test.tsx`, `app/src/components/NotificationPrompt.test.tsx`, `app/src/App.test.tsx` if it exists, otherwise a `ParentShell` case in `NotificationPrompt.test.tsx`

**Interfaces:**
- Consumes: everything Task 4 produces.
- Produces: `NotificationSettings({ push = webPush })`, `NotificationPrompt({ push = webPush })`.

Spanish text (English says the same):

| Key | Text |
|---|---|
| `notify.title` | Notificaciones |
| `notify.promptTitle` | Entérate cuando te envíen una factura |
| `notify.turnOn` / `notify.notNow` | Activar notificaciones / Ahora no |
| `notify.on` / `notify.turnOff` | Activadas en este teléfono / Desactivar |
| `notify.help` | Te avisamos cada vez que tu hijo te envía una factura. El aviso muestra su nombre, la actividad y el valor, también con la pantalla bloqueada. |
| `notify.blocked` | Este teléfono tiene bloqueadas las notificaciones de Money Kids. Permítelas en los ajustes del teléfono y vuelve a abrir la app. |
| `notify.install` | En iPhone, primero agrega Money Kids a la pantalla de inicio: toca Compartir y luego "Agregar a inicio". Ábrela desde ahí y activa las notificaciones. |
| `notify.unsupported` | Este teléfono no admite notificaciones. |
| `notify.failed` | No se pudo cambiar. Revisa tu internet e intenta otra vez. |
| guide item | Notificaciones: Si las activas en ⚙️ Ajustes, el nombre de tu hijo, la actividad y el valor pasan por Firebase y por el servicio de avisos de tu teléfono (Google, Apple o Mozilla). |

- [ ] **Step 1: Write the failing tests** with a fake `PushClient`:
  - Settings: each of the five states shows its text, and only `off` has the turn-on button and only `on` the turn-off button; turning on shows `notify.on`; a failed turn-off shows `notify.failed` and still `notify.on`; opening Ajustes while on calls `getToken`.
  - Prompt: shown for `off` and, with the install text and no turn-on button, for `needs-install`; hidden for `on`, `blocked` and `unsupported`; "Ahora no" hides it and it stays hidden after a new render; turning on hides it; a failure shows `notify.failed` and keeps the card.
  - App start: a signed-in parent with notifications on and a new token ends with the new token stored.
- [ ] **Step 2:** Run `npm run test:app`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** with `Card`, `Button`, `ErrorBanner` and `useBusy`. The tap handler calls `turnOn` before anything else that waits.
- [ ] **Step 4:** Run `npm run test:app && npm run typecheck && npm run test:e2e`. Expected: all pass; e2e screens are unchanged because the feature is not configured there.
- [ ] **Step 5: Commit** `feat(app): parents turn invoice notifications on from the inbox or Ajustes`

---

### Task 6: Production settings

**Files:**
- Modify: `.github/workflows/deploy.yml` (`VITE_FB_APP_ID`, `VITE_FB_MESSAGING_SENDER_ID`, `VITE_FB_VAPID_KEY`, in both `env` and the written file), `app/.env.example` and `README.md` (the three keys; they are public), `scripts/check-prod-iam.sh`
- Create: `docs/parent-notifications-production.md`

- [ ] **Step 1: Extend `check-prod-iam.sh`** with check 4 and update its header and the workflow comment. Fail, with the fix command, if none of the runtime account's project roles includes `cloudmessaging.messages.create` (`gcloud iam roles describe`) or if `fcm.googleapis.com` is not enabled. Warn if the deployer may not read either.
- [ ] **Step 2:** Run `bash -n scripts/check-prod-iam.sh`. Expected: no output. Running it against production is read-only, but ask the user first.
- [ ] **Step 3: Write the checklist:** where to find the three values in the Firebase console, `gh secret set` for each, the role fix, how to turn the feature off (empty `VITE_FB_VAPID_KEY`, then deploy), and the phone checks. Phone checks, on one Android and one installed iPhone, app closed: the notification arrives; the tap opens the invoice; with a PIN and the phone in the kid's view, the PIN comes first; with the app open it still shows; a resend alerts again; after Desactivar nothing arrives.
- [ ] **Step 4: Run everything:** `npm run typecheck && npm run test:rules && npm run test:functions && npm run test:staging && npm run test:app && npm run build:app && node scripts/check-sw.mjs && npm run test:e2e`. Expected: all pass.
- [ ] **Step 5: Commit** `chore: production settings and checks for parent notifications`
- [ ] **Step 6:** Final review, then open a PR. The merge waits for the user: the three secrets must exist first, or the feature ships switched off.
