# Every option speaks, for kids who can't read (5–8 mode)

## Why
At 5–8 the kid screens are mostly pictures: an activity tile is an icon and a
price, and its name lives only in `aria-label`. A kid who can't read can't tell
"Lee un libro y cuéntamelo" from "Ordena tu cuarto". Today the pig speaks about
20 fixed screen lines (`voice/lines.json`), but no option says what it is.

## Goals
- In 5–8 mode, every option on the kid screens can be heard before it is chosen.
- Names that parents write (activities) are spoken too, not only fixed labels.
- Every option has its words on screen as well: activities show title and
  description, picture-only buttons get a label.

## Non-goals
- No change for 8–12 and 12–16, nor for any parent screen.
- No new recorded clips, no server work, no new secrets.
- No reading of text the kid typed (at 5–8 the kid types nothing).

## Anti-goals
- A tap must never choose something the kid only wanted to hear.
- The voice must never block the app: no voice → the screen still works.
- Two voices never talk at once (the pig and the phone).

## Approaches (picked: the phone's built-in voice + one shared option)
- **Voice source, picked by the user: the phone's built-in voice** (browser
  `speechSynthesis`). Free and immediate; robotic and differs per phone, and
  some phones lack a Spanish voice. Rejected: the parent records each activity
  (more steps for the parent); a Cloud Function calls ElevenLabs on save
  (puts an API key on the server, which has none today).
- **Interaction, picked by the user: 5–8 only; my call within it: first tap
  reads, second tap chooses.** A 🔊 per option was the alternative; small
  targets are hard at 5.
- **Build: one shared `SpeakableOption`** used by every kid option, rather than
  speech added screen by screen (inconsistent, new options silent by default)
  or long-press (young kids don't discover it).

## The design
**`speak(text)` in `VoiceContext`.** Uses `speechSynthesis` with the app
language (`es-*` / `en-*` voice, best match). It obeys the mute toggle, stops
the pig's clip player first, and `say()` cancels any ongoing speech, so only one
voice talks. `canSpeak` is false when the API is missing, no voice for the
language exists, or voice is muted.

**`SpeakableOption`** wraps a button or link. At 5–8, with `canSpeak`:
- first tap: speaks the option's label and marks it selected (a visible ring,
  `aria-pressed`-style state); nothing is chosen;
- a second tap on the same option chooses it (its normal `onClick` / navigation);
- tapping another option moves the selection there and speaks that one;
- leaving the screen clears it.
Otherwise (older modes, muted, or no voice available) it is the plain button —
one tap chooses — so a silent phone never needs a pointless extra tap.

**What it speaks:** the option's `data-speak` text when it has one, else its
accessible name (`aria-label`, else its visible text), so a new option speaks
without extra work. Where the pig already has a clip for an option (price piles
say the amount), the clip plays instead.

**Every option also has words on screen (user's requirement: text and audio).**
At 5–8 today an activity is only an icon and a price. Decided with the user:
- Activity options (KidHome and NewInvoice's activity step) show the icon, the
  price, the **title** (large) and the parent's **description** (smaller, at
  most 2 lines). At 5–8 they become a one-column list instead of an icon grid.
  The audio reads **title and description**: "Title. Description." (title only
  when the description is empty).
- Picture-only buttons get a short visible label under the picture, the same
  words the audio reads: 📷 `kidHome.showWhatIDid`, ⬅️ `kidNew.backToPillars`,
  🏠 `kidNew.backHome`, the kid's own icon `kidProfiles.switch`, the avatar
  link `avatar.change` / `avatar.pick`.
- Options that already have words (pillars, tabs, "Lo hice", "Siguiente") are
  spoken as they are.
These visible changes are 5–8 only, like the rest.

**Where (5–8 kid screens):**
- Kid tabs (`BottomTabs` in `KidShell`) and the profile switch / avatar links.
- KidHome: activity tiles, "show what I did" camera.
- NewInvoice: pillar tiles, activity tiles, "✨ other", price piles, "I did it",
  "Next", back buttons.
- InvoicePhotos: add photo, remove photo.
- KidInvoices: each invoice's "open"; the empty-state action.
- InvoiceNegotiation: accept the offer, send / resend, back.
- KidProfiles: each kid's button, "add".
Exempt: the mute toggle and the pig (they already speak or must act at once),
and the balance hero (already says the balance).

**Tests:** a fake `speechSynthesis` in the app test setup. Unit: speak picks the
language, respects mute, cancels on `say`. `SpeakableOption`: first tap speaks
and doesn't choose; second chooses; another option moves the selection; 8–12
and no-voice choose on the first tap. One screen test per screen above; the e2e
5–8 flow taps twice where it chooses.

## Left to the builder
The ring's exact look (use the existing focus/primary tokens); the voice-match
order when several voices exist; whether the selection also clears after a
timeout.
