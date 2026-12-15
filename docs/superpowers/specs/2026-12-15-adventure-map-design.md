# Adventure map: every approved activity is a step

## Why
Make kids excited to do more real activities, the way a game makes you want
to play one more level. Today a kid sees a list of activities and a balance;
nothing shows how far they have come or what is coming next. The map turns
each approved activity into visible progress on a trail, with the kid's own
avatar walking it and a reward every few steps.

## Goals
- A new **map** for the kid: a winding trail going up the screen, the kid's
  avatar standing on the next stop, done stops behind them.
- **Every approved activity is one step.** Any activity counts, repeatable or
  one-time, whatever its price.
- A 🎁 **milestone every 5 steps** that unlocks a **special avatar** only the
  map can give. Rewards are fun only: no money.
- Progress is **kept by the server** and cannot be faked from the phone: the
  database refuses a special avatar the kid has not earned.
- **All ages**, with a toned-down look for 12–16.

## Non-goals
- No money rewards, bonuses, or anything touching balances or the ledger
  beyond the one counter added to the approval transaction.
- No parent-built routes or quests (a possible later add-on, not now).
- No in-app mini-games or quizzes.
- No change to the parent screens' code. (Parents do see a special avatar,
  because `avatarEmoji` learns the new ids; see Avatars.)
- No change to how activities are sent, approved, countered or returned.

## Anti-goals (a failure even if it works)
- The map makes kids feel bad: a step taken away, a "you failed" moment, or
  a returned activity that visibly moves them backwards.
- A kid loses an avatar they already have, or one of today's 30 avatars
  becomes locked.
- The map becomes the thing to do instead of real activities (it must only
  move when a parent approves real work).
- A bug in the new counter breaks or slows approvals: approving an activity
  is the most sensitive path in the app (it moves money).
- Teens find it babyish and it makes the whole app feel less cool.

## Constraints (from the project)
- Approval happens only in `approveInTransaction`
  (`functions/src/approval.ts`), reached by `approveInvoice` (from `sent`) and
  `acceptCounterOffer` (from `countered`). `approved` is terminal in the
  shared state machine (`packages/shared/src/invoiceStatus.ts`), so an invoice
  is approved at most once and the count only ever goes up.
- The kid document (`families/{familyId}/kids/{kidId}`) is readable by the kid
  and their parents; `firestore.rules` already protects `spendableBalance` and
  `savingsBalance` from client writes and restricts `avatar` to a fixed list
  (`avatarOk`), kept in step with `app/src/lib/avatars.ts` by
  `avatars.test.ts`.
- A kid may update only their own `avatar` (rules, `kids/{kidId}` update).
- Avatars are emoji (`AVATARS` in `app/src/lib/avatars.ts`), picked in
  `AvatarPicker` from `/kid/avatar`.
- Kid screens live under `/kid/*` (`app/src/kid/kidRoutes.tsx`), with bottom
  tabs Home 🏠, New 📷, Invoices 📋.
- Age modes `5-8`, `8-12`, `12-16` (`useKidSession().ageMode`); the pig speaks
  recorded clips from `app/src/voice/lines.json` (auto-narration only at 5–8).
  New clips are added to `lines.json` and generated with
  `npm run voice` (`scripts/generate-voice.mjs`; real clips need the
  ElevenLabs key, placeholders work without it).
- The kid app works offline from the Firestore cache; the map must render
  from cache and never block on the network.
- Spanish and English throughout (i18n).

## Approaches
1. **Phone works it out** — the map counts approved invoices on the phone and
   decides unlocks there. No server change; but unlocks can be faked by a
   tech-savvy kid.
2. **Server keeps score (picked)** — the approval transaction adds a step to
   the kid's profile; database rules check a special avatar against it.
   Cannot be faked; costs a change in the approval path and a one-time
   backfill.
3. Mini-games or parent-built routes as the steps — rejected earlier: the
   user chose "every approved activity is a step".

The user picked **2**, so earned avatars are enforced, not just displayed.

## Decided

### Progress on the server
- The kid document gets **`mapSteps`** (integer, number of approved
  invoices). `approveInTransaction` adds
  `mapSteps: FieldValue.increment(1)` to its existing `tx.update(kidRef, …)`:
  same transaction, same write, so a step exists exactly when an approval
  does. No other server path changes.
- **Unlocks are derived, not stored:** the special avatar for milestone *n*
  (n = 1, 2, …) is unlocked when `mapSteps >= 5 × n`. One number is the whole
  state, so there is nothing to drift.
- **Rules:**
  - `mapSteps` joins the balances as server-only: no client (kid or parent)
    may change it; a kid created by a parent starts with it absent or `0`.
  - `avatarOk` accepts today's 30 ids as before, **plus** a special id only
    when the kid's stored `mapSteps` (on `resource.data`) is at least that
    avatar's threshold. Thresholds live in a map in the rules, kept in step
    with the app list by a test, the same way `avatarOk` is today.
- **Backfill:** a one-time admin script (in `scripts/`, like
  `seed-demo.mjs`) sets each kid's `mapSteps` to their count of approved
  invoices, in a transaction per kid so an approval landing mid-run is not
  lost. Safe to run again (it sets the true count, it does not add). Run it
  once right after deploying the server change.

### The map screen
- A new kid tab **🗺️ Map**, route `/kid/map`, placed second: 🏠 🗺️ 📷 📋.
  Home is unchanged.
- **Winding trail going up** the screen (mockup "A"); the kid scrolls down to
  see where they have been. Drawn with SVG in React, like the pig and coins;
  no game engine.
- **Stops:**
  - done stops: filled, coloured by the pillar of the activity that earned
    them (from the kid's approved invoices, oldest first), with a ✓;
  - **waiting stop:** if the kid has an activity `sent` and not yet
    decided, the next stop glows pink ⏳ ("waiting for a parent").
    *(Builder-check call)* A `countered` invoice does not glow: it is
    waiting on the kid, not the parent, like `returned`; the invoice screen
    already tells the kid what to do;
  - next stops: dashed outlines with "?", showing up to the next 🎁;
  - a 🎁 on every 5th stop.
- **The avatar** stands on the next stop to reach (stop `mapSteps + 1`),
  bobbing. A kid with no avatar shows ✨, as Home does.
- **Moving forward:** when the map opens and `mapSteps` is higher than the
  last value this phone showed for this kid, the avatar hops stop by stop
  to its new place; reaching a 🎁 opens it and reveals the new avatar, with
  a button to put it on now. The last-shown value is kept on the device per
  kid; on a new device the kid simply sees the current state, no replay.
- **First opening, once per kid (decided by the user):** the first time a
  kid opens the map and already has steps (from the backfill), they get a
  one-time "look what you already earned" celebration: the pig celebrates,
  every special avatar they have unlocked appears together, with a button
  to wear one. With none unlocked yet, it is a short welcome to the trail.
  Afterwards the map behaves as above. Remembered on the device per kid; if
  it shows again on a second phone, that is acceptable.
- **Never backwards:** a returned activity just removes the waiting glow.
- **A line of encouragement** near the avatar: how many steps to the next 🎁.

### Avatars
- A **new list of special avatars**, separate from the 30 free ones, each
  with its milestone number. They appear in the avatar picker after the free
  ones: unlocked ones are pickable, locked ones show 🔒 and how many steps
  are left. Earned avatars get a gold ring on the kid screens.
- *(Builder-check call)* `avatarEmoji()` in `app/src/lib/avatars.ts` learns
  the special ids, so parent screens (Progreso, Inbox, Niños, invoice review)
  show the special emoji with no code change there; no gold ring on parent
  screens.
- After the last special avatar, 🎁 milestones still appear and celebrate
  (pig and coins), with no new avatar.

### By age
- **5–8:** everything above, plus the pig speaks: new recorded lines for "you
  moved forward", "a chest is close", "you unlocked a new friend", and the
  first-opening "look what you already earned". Lines
  carry no numbers (the number is shown on screen).
- **8–12:** same look; the pig lines play when tapped, not automatically, as
  elsewhere at this age.
- **12–16, toned down:** plainer flat stops, no pig voice, and milestones
  read as "Level 2, Level 3…" in place of chests; unlocks work the same.

## Left to the builder
- The exact special avatars (emoji not in today's 30; fun, readable at
  small size on Apple and Android; boys and girls alike) and how many
  (at least 10, so the first 50 steps all unlock something).
- Trail geometry, spacing, colours (from `tokens.css`; pillar colours as
  used elsewhere), and animation timing; respect reduced motion (no hops,
  just the final position).
- Exact copy in Spanish and English, and the pig lines' wording.
- How far up the trail renders ahead (at least to the next 🎁) and how far
  back (all done stops, or a sensible window with scrolling).
- Where the "last shown" value is stored on the device.
- Test layout, following the existing suites: functions (approval increments
  once, on both entry points), rules-tests (mapSteps write-protected; special
  avatar allowed only at threshold), app (map states, hop, unlock, age modes).
