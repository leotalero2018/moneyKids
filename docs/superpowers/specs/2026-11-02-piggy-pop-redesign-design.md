# Money Kids — Piggy Pop Redesign (look, voice, voice notes)

**Date:** 2026-11-02
**Status:** Draft design, pending approval

## Why

The app works end to end, but it looks like an admin tool: no logo, a muted
teal palette, system fonts, and a silent one-line celebration. The first real
users are a 5- and a 6-year-old who **cannot read yet**, and the product owner
wants it to feel like the apps kids already love (Duolingo was the reference:
mascot, bright colour, streaks, reward moments).

Success: a 5-year-old can open the app, understand their balance, see what
they can earn, and send an invoice with a photo and their own voice, **without
an adult reading anything to them**. The app should also stay credible for kids
up to 16.

## Goals

1. **Piggy Pop brand** across the whole app: a piggy-bank mascot that is also
   the logo, pastel pink/purple palette, the rounded *Baloo 2* typeface.
2. **The kid UI grows up with the kid** through the three existing age modes.
3. **The pig talks**: pre-generated character voice lines (ElevenLabs) in
   Spanish and English, including spoken amounts.
4. **Kids record voice notes** on invoices; parents play them while reviewing.
5. **Real celebrations**: approval shows the pig celebrating, falling coins,
   and a spoken cheer.
6. **Calm parent side**: same palette, font and logo, but no mascot animation,
   no voice, denser lists.

## Non-goals

- **Streak bonuses that pay real money.** Agreed as the *next* project (weekly
  streak, counted by send date, only approved invoices count, parent-set
  bonuses credited server-side). This project may show a streak flame only if
  it is computed from existing data; no new money paths.
- Speaking parent-written text. Parent-written activities get a picture, not a
  voice.
- Any runtime call to ElevenLabs. No API key on the server or in the bundle.
- Speech-to-text of voice notes.
- QR join codes, push notifications, native apps (unchanged from v1 spec).

## Anti-goals (failure even if it "works")

- A screen in 5–8 mode that a non-reader cannot get through alone.
- Anything that makes the coins look like a separate fake currency. Every
  coin shown is real money in the family's currency.
- Babyish enough that a 13-year-old is embarrassed (12–16 must feel grown-up).
- Breaking the money invariants: integer minor units, server-only money
  writes, and the rules/tests that guard them.

## Brand

- **Mascot and logo:** a round pink piggy bank (coin slot on top, snout,
  single eye), drawn as SVG. Variants: full logo (pig + "MoneyKids" wordmark),
  pig-only mark, and app icons (`app/public/icon-192.png`, `icon-512.png`,
  `apple-touch-icon.png`, plus favicon) regenerated from the SVG via the
  existing `scripts/make-icons.mjs`.
- **Mascot states** (SVG, CSS-animated): idle, talking (tapped / speaking),
  cheering (approval), thinking (waiting for parent), sad-but-kind (returned
  with feedback; never scolding).
- **Palette (starting point; the builder may tune for contrast):**
  pink `#ff7eb6`, deep pink `#d6336c`, purple `#b45cf2` (primary action),
  deep purple `#8b3fc4`, background gradient `#fff0f6 → #f3e8ff`, ink
  `#4a2b5e`. 12–16 dark variant: background `#2b1a3d`, surface `#3a2652`,
  ink `#f6eaff`. Pillar colours stay distinct (learn / courage / ideas / help).
- **Type:** Baloo 2 (600/800), self-hosted so it works offline in the PWA.
- **Buttons:** pill-shaped with a solid bottom shadow ("pressable" 3D look).
- All values go through `app/src/styles/tokens.css` and
  `app/src/styles/ageModes.css`; components keep using tokens only.
- Text contrast must meet WCAG AA in every mode, including white-on-purple
  buttons and the dark 12–16 theme.

Reference mockups: `.superpowers/brainstorm/*/content/visual-direction.html`
(option B) and `piggy-grows-up.html`.

## Kid UI by age mode

The mode is already derived from birth year with a parent override
(`app/src/kid/ageMode.ts`); this project changes what each mode looks like.

### 5–8 (no reading required)

- **Home:** pig at the top, balance as a coin/bill pile with the number under
  it, streak flame if available, ways-to-earn as a 2-column grid of **picture
  tiles** (icon + price, no title text), one giant button "📷 Show what I did".
- **Every interactive element has a picture and a spoken label.** Text may be
  present for parents but is never required.
- **Invoice flow:** pick a tile (or a pillar for free-form) → take photos
  and/or **record a voice note** → send. Each step is narrated by the pig.
  A voice note alone is enough to send (no photo required); at least one of
  photo or voice note is required, checked in the client (rules unchanged on
  this point — the auto-filled pillar text keeps satisfying `description`).
- **Price at 5–8 (decided):**
  - Tapping an activity tile uses the activity's `suggestedPrice` as the ask.
    No price step.
  - Free-form invoices show **three coin piles — small, medium, big** —
    pictures only, with the pig speaking each amount. Each pile maps to an
    amount the parents set once per family in Settings.
  - Store as `families/{familyId}.coinPiles = {small, medium, big}` in minor
    units: positive integers, strictly increasing, parent-writable only,
    rule-validated with tests. Missing → per-currency defaults (my call:
    USD 100/300/500, COP 2000/5000/10000; other currencies scale from
    `minorDigits` like today's `PRICE_CHOICES`).
  - Replaces `PRICE_CHOICES` for 5–8 only; 8–12 and 12–16 keep typing an
    amount.
- The pig speaks **automatically** on entering each screen and step; tapping
  the pig repeats the line.

### 8–12

The selected Piggy Pop home: logo, balance card ("In my piggy"), savings line,
list of ways to earn with titles and prices, "+ New invoice". Short prompted
text fields as today. Voice notes optional. The pig speaks only when tapped,
except celebrations.

### 12–16

Same pig and font, dark plum theme, denser layout, earnings stats (already
built in Plan 3 Task 9, restyled). Gradient balance card. Pig speaks only when
tapped. Voice notes optional.

### All modes

- A **mute toggle**, remembered per device.
- Celebration on approval: pig cheering, falling coins, spoken cheer with the
  amount. Must respect `prefers-reduced-motion` (no falling coins; static
  cheering pig) as the current `Celebrate` does.

## Activity pictures

Activities currently have no picture field. Add an `icon` to activities,
chosen by the parent from a **fixed built-in icon set** when creating or
editing an activity (no uploads). The starter catalog
(`app/src/lib/catalog.ts`) gets an icon per entry. Free-form invoices use the
pillar icon. Existing activities without an icon fall back to their pillar
icon. Requires a Firestore rules change (allowed keys on activities, value
must be in the known set) and rules tests.

## The pig's voice

- **Source:** a character voice generated with the product owner's ElevenLabs
  subscription, Spanish and English. Generated **offline by a script** in the
  repo (e.g. `scripts/generate-voice.mjs`) that reads the API key from the
  developer's environment and writes audio files into the app's static assets.
  The key is never committed and never shipped.
- **Line inventory:** a single source file listing every line id with its ES
  and EN text (instructions per screen, cheers, returned/countered messages,
  streak messages, errors a kid can hit). Generated files are committed so CI
  and production need no ElevenLabs access. Re-running the script regenerates
  only changed lines.
- **Spoken amounts** are stitched from pre-generated fragments: lead-ins
  ("You earned", "You have"), numbers, and currency words. Must handle:
  - both languages' number grammar (ES and EN),
  - the family's currency from `families/{id}.currency` with correct
    singular/plural names, at minimum **USD and COP**, and
  - COP's large values (e.g. 20.000 pesos), so numbers compose up to at least
    the hundreds of thousands. Minor units (cents) are spoken when non-zero
    for currencies that have them.
  If stitching for a given currency/amount is not possible, the pig says a
  generic cheer instead of a wrong number. Amount formatting always goes
  through the shared money helpers; no floats, no hardcoded `/100`.
- **Playback** uses the Web Audio / `HTMLAudioElement` APIs. Clips are cached
  by the PWA service worker so the pig works offline. Audio must start from a
  user gesture where browsers require it (iOS Safari): the first tap on the
  kid shell unlocks audio.
- **Language** follows the device's chosen app language (existing i18n).

## Kid voice notes

- **Recording:** `MediaRecorder` in the browser, **max 30 seconds**, one note
  per invoice (re-record replaces it). Big record/stop button with a visible
  timer and playback before sending.
- **Formats:** whatever the browser produces: typically `audio/webm` (Chrome,
  Android) or `audio/mp4` (iOS Safari). Both must play back on parents' phones;
  the builder verifies cross-playback (e.g. a note recorded on Android plays
  on an iPhone) and transcodes or constrains the format if it does not.
- **Storage:** next to the photos, under
  `families/{familyId}/kids/{kidId}/invoices/{invoiceId}/`, with the **same
  access rules as photos** (owning kid and family parents read; writes only
  while the invoice is kid-editable; sibling isolation). Storage rules extend
  the allowed content types to `audio/*` with a separate size cap (e.g. 2 MB).
- **Invoice field:** a new optional `voicePath` on the invoice, editable in
  the same states as `photoPaths`, rule-validated (string, bounded length,
  must sit under the invoice's own path). The `→ sent` transition needs
  **either** a description, a voice note, or a photo, so 5–8 kids are not
  forced to type.
- **Parent review:** `InvoiceDetail` shows a play button for the voice note
  next to the photos.
- **Offline (my call):** photos today do **not** survive offline — a failed
  `uploadBytes` just shows `kidNew.photoFailed`. Voice notes match that: the
  recording stays in memory and retries while the screen is open, with a
  visible retry. Surviving reload or app close (an IndexedDB upload queue) is
  out of scope for this project.

## Parent voice replies (decided: optional)

When returning an invoice or sending a counter-offer, the parent may type a
note, **record a voice reply**, or both, so a non-reading kid can understand
the feedback alone.

- Recorded and stored like kid voice notes (same formats, ≤30 s, same audio
  size cap) under the invoice's Storage path.
- Referenced by a new optional invoice field `parentVoicePath`, written **only
  by a family parent**, only while the invoice is `returned` or `countered`
  (status `sent` is not Storage-writable, so the upload and field write happen
  right after the transition). Kids can never set or change it. Rules tests:
  parent allowed, kid denied, wrong status denied, path must be under the
  invoice's own prefix.
- Kid side: the returned/countered screen shows a big play button with the
  pig ("Mom/Dad left you a message!"); in 5–8 it plays automatically once.
- A resend (`→ sent`) leaves `parentVoicePath` in place for history; a newer
  reply replaces it. The event history keeps the text note as today.
- **Tests:** rules tests for the new field and the audio Storage path (owner
  kid allowed, sibling denied, parent allowed, non-editable status denied,
  oversize denied, non-audio/non-image denied), component tests, and an e2e
  step that attaches a voice note.

## Parent UI

Same tokens, font and logo; the light pastel theme with less decoration. No
mascot animation, no pig voice. Inbox, detail, activities, kids, payouts and
settings keep their current structure; restyle only. New: icon picker on the
activity form, voice-note player on invoice detail, an optional voice-reply
recorder next to the return / counter-offer note, and coin-pile amounts in
Settings.

## Constraints

- Stack unchanged: React + Vite PWA, CSS modules + design tokens,
  react-i18next, Firebase. No UI framework migration.
- No new backend secrets, no new callables. Rules changes only as listed
  (activity `icon`, invoice `voicePath` and `parentVoicePath`, family
  `coinPiles`, Storage audio).
- Every existing test suite must keep passing; existing tests that assert on
  text or structure may be updated, not deleted, to match the new UI.
- Bundle: audio clips are lazy-loaded or service-worker cached, not inlined
  in the JS bundle.
- Accessibility: every picture-only control still has an accessible name
  (screen readers and Playwright selectors rely on it).

## Decided by the product owner

- Direction **B, Piggy Pop**, for every age; screens grow up by age mode.
- First users are 5 and 6 and cannot read: pictures and voice are required.
- **Both** voice features: the pig talks, and kids record voice notes.
- Pig voice is a **generated character voice via ElevenLabs**.
- The pig speaks **only fixed lines and amounts**; parent-written activities
  rely on a picture.
- Parent screens share the brand but stay calm.
- Look comes first; streak bonuses are the next project.

- 5–8 free-form price: **three coin piles** mapped to parent-set amounts.
- Parent feedback: text, an **optional voice reply**, or both.

## Designer's calls (from the builder review — object if wrong)

- **Pig voice generation:** `scripts/generate-voice.mjs` runs on the product
  owner's machine with `ELEVENLABS_API_KEY` from their environment. Until it
  has run, the app ships clearly fake placeholder clips; tests run against
  whatever clips are committed and must not depend on ElevenLabs.
- **When the celebration fires:** on the kid's next app open / home visit
  after one or more approvals, as **one combined cheer** for all new
  approvals. "Already celebrated" is remembered **per device** (local
  storage of the last celebrated approval), so a second device may replay
  it once. Opening an approved invoice still shows its own celebration.
- **Spoken amount:** the net credited to spendable, plus the savings part:
  "You got 7,000 pesos, and 2,000 went to your savings!" Withheld deductions
  are shown on the pay stub, not spoken.
- **Offline voice notes:** in-memory retry only (see Kid voice notes).
- **Send requirement:** photo or voice note, client-checked.

## Left to the builder

- The pig's name, exact voice choice in ElevenLabs, and the line wording.
- Exact palette tuning for contrast, animation details, icon set contents.
- The audio format strategy, as long as cross-device playback works.
- Whether the streak flame appears in this project (only if derivable from
  existing data) or waits for the streak project.
