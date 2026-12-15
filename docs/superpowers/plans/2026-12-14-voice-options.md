# Every Option Speaks (5–8 mode) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In 5–8 mode, every kid option shows its words on screen (activities: title and description), and the first tap reads it aloud with the phone's voice and rings it; the second tap chooses it.

**Architecture:** `VoiceContext` gains `speak(text)` and `canSpeak` on top of the browser's `speechSynthesis`. One `ReadFirstZone` wraps the whole kid shell and catches clicks in the capture phase: the first tap on a `button`/`a`/`[role=button]` is stopped, spoken and marked `data-armed`; the second passes through. This is the design's "shared speakable option" done once, by event delegation, so every option on every kid screen (and any added later) gets it without per-screen code. Elements that must act at once opt out with `data-read-first="off"`.

**Tech Stack:** React 18 + Vite, react-router v6, react-i18next, Vitest + Testing Library (jsdom), Firebase emulators for screen tests.

**Spec:** `docs/superpowers/specs/2026-12-14-voice-options-design.md`

## Global Constraints
- 5–8 mode only (`useKidSession().ageMode === '5-8'`); 8–12, 12–16 and every parent screen unchanged.
- No new recorded clips, no server or functions change, no new dependency.
- When `canSpeak` is false (no `speechSynthesis`, no voice for the app language, or muted) an option chooses on the first tap, exactly as today.
- Only one voice at a time: `speak` stops the clip player; `say` cancels speech.
- Spoken text is the element's `data-speak`, else its accessible name: `aria-label`, else its trimmed `textContent`. No text → no arming, the tap chooses.
- Activity options speak `"<title>. <description>"`, or just `"<title>"` when the description is blank.
- Opt-outs (`data-read-first="off"`): the mute toggle, the 💬 replay button, the `Pig` button, the KidHome balance hero, NewInvoice price piles (they already speak their amount and only mark a selection).
- Speech: `lang` from the app language (`es`/`en`), `rate` 0.9.
- Work on a new branch `feat/voice-options` from `main` in a worktree (the main checkout holds uncommitted weekly-progress work); the spec file is copied in and committed with Task 1.

## Review Focus
- Voices load late (Chrome fills `getVoices()` only after `voiceschanged`): `canSpeak` must turn true then, not stay false forever (Task 1 test `voices arriving later enable speech`).
- The armed option unmounts (pillar tile → activity step) or the route changes: the next tap on a new option reads, it is not treated as a second tap (Task 2 tests `route change disarms`, `detached element is not armed`).
- Muting while an option is armed: the next tap on it chooses, and a tap on another option chooses at once (Task 2 test `muted chooses on first tap`).
- An icon-only control with no label (decorative `aria-hidden` content only) must not swallow taps (Task 2 test `unlabelled control chooses`).
- A disabled button never arms or speaks (browser fires no click; Task 2 test `disabled button stays silent`).

---

### Task 1: `speak` and `canSpeak` in VoiceContext

**Files:**
- Create: `app/src/test/fakeSpeech.ts`
- Modify: `app/src/voice/VoiceContext.tsx`
- Test: `app/src/voice/VoiceContext.test.tsx`
- Add (copy from main checkout): `docs/superpowers/specs/2026-12-14-voice-options-design.md`

**Interfaces:**
- Produces on `Voice`: `speak(text: string): void` and `canSpeak: boolean`.
- Produces `installFakeSpeech(opts?: { voices?: { lang: string; name: string }[] }): FakeSpeech` and `uninstallFakeSpeech(): void` in `test/fakeSpeech.ts`. `FakeSpeech` has `spoken: { text: string; lang: string; rate: number }[]`, `cancelCount: number`, `setVoices(v)`, which fires `voiceschanged`. It assigns `window.speechSynthesis` and a minimal `window.SpeechSynthesisUtterance`. Nothing installs it by default, so existing tests see no speech API and keep one-tap behaviour.

- [ ] **Step 1: Write the failing tests** in `VoiceContext.test.tsx`, each rendering a probe component inside `VoiceProvider` with a fake player:
  - `speak uses the app language`: voices `[{lang:'es-CO'},{lang:'en-US'}]`, i18n `es`; `speak('Lee un libro')` → `spoken[0]` equals `{ text: 'Lee un libro', lang: 'es-CO', rate: 0.9 }`.
  - `canSpeak is false without the API`: no fake installed → `canSpeak === false`; `speak('x')` does not throw.
  - `canSpeak is false with no voice for the language`: voices `[{lang:'en-US'}]`, i18n `es` → false.
  - `voices arriving later enable speech`: install with `voices: []` → false; `setVoices([{lang:'es-ES'}])` → true.
  - `muted silences speech`: `setMuted(true)` → `canSpeak === false`, `speak('x')` pushes nothing.
  - `speak stops the clip player`: the fake player's `stop` is called once by `speak`.
  - `say cancels speech`: `say('home_welcome')` increases `cancelCount` by 1.
- [ ] **Step 2: Run** `cd app && npx vitest run src/voice/VoiceContext.test.tsx`. Expected: the new tests FAIL (`speak is not a function`).
- [ ] **Step 3: Implement** in `VoiceProvider`:
  - Keep the voice list in state, read from `speechSynthesis.getVoices()` on mount and on `voiceschanged`, and remove the listener on unmount.
  - `canSpeak = !muted && voices.some(v => v.lang.toLowerCase().startsWith(lang))`.
  - `speak` does `cancel()`, then stops the player, then speaks an utterance with `lang` set to the best voice's `lang`. The best voice is the one whose region matches `navigator.language`, else the first match. Set `rate` to 0.9.
  - At the start of `say`, call `speechSynthesis.cancel()` when the API exists.
  - Wrap every API touch in `try`. The `SILENT` default gets `speak: () => {}` and `canSpeak: false`.
- [ ] **Step 4: Run** the same command. Expected: PASS, including the existing tests.
- [ ] **Step 5: Commit** `feat(app): the voice can speak any text with the phone's voice`.

### Task 2: `ReadFirstZone`

**Files:**
- Create: `app/src/voice/ReadFirst.tsx`, `app/src/voice/ReadFirst.test.tsx`
- Modify: `app/src/styles/ageModes.css` (ring)

**Interfaces:**
- Consumes: `useVoice().speak`, `useVoice().canSpeak` (Task 1).
- Produces: `ReadFirstZone({ enabled, children }: { enabled: boolean; children: ReactNode }): JSX.Element`. It renders a `div` with `display: contents` and an `onClickCapture` handler. It also exports `READ_FIRST_OFF = { 'data-read-first': 'off' } as const` for opt-outs.

Behaviour of the capture handler:
1. Do nothing when `!enabled || !canSpeak`.
2. Find the control with `target.closest('button, a, [role="button"]')`. Do nothing if there is none, if it is inside `[data-read-first="off"]`, or if it has nothing to say (`data-speak` ?? `aria-label` ?? `textContent`, trimmed).
3. If it is the armed element and still `isConnected`, pass the click through and disarm.
4. Otherwise call `preventDefault()` and `stopPropagation()`, move `data-armed="true"` from the old element to this one, and call `speak(name)`.

Keep the armed element in a ref and clear it when `useLocation()` `pathname`/`search` changes.

- [ ] **Step 1: Write the failing tests.** Render inside `MemoryRouter` + `VoiceProvider` + fake speech with an `es` voice, with a button `onClick` spy and a `Link` to `/next` whose route renders "NEXT":
  - `first tap reads and does not choose`: click the button → spy not called, `spoken[0].text` is the button's text, `data-armed="true"`.
  - `second tap chooses`: click twice → spy called once, `data-armed` is removed.
  - `another option moves the ring`: click A, then B → B armed, A not, spoken `[A, B]`, nothing chosen.
  - `link navigates on the second tap`: one click → "NEXT" absent; second → present.
  - `aria-label wins over text`: `<a aria-label="Lee un libro"><span aria-hidden>📚</span>$5.000</a>` → spoken `Lee un libro`.
  - `data-speak wins over aria-label`: `<a aria-label="Lee" data-speak="Lee. Con un adulto.">` → spoken `Lee. Con un adulto.`
  - `opt-out acts at once`: a button inside `data-read-first="off"` → spy called on the first click, nothing spoken.
  - `disabled when not enabled`: `enabled={false}` → first click chooses.
  - `muted chooses on first tap`: arm A, `setMuted(true)`, click A → chosen; click B → chosen.
  - `unlabelled control chooses`: `<button><span aria-hidden="true">⬅️</span></button>` → spy called on the first click.
  - `route change disarms`: arm a button, navigate programmatically, click it again (same element still rendered) → read again, not chosen.
  - `detached element is not armed`: arm a button, unmount it and mount a new one with the same text → the first click on the new one reads.
  - `disabled button stays silent`: `<button disabled>` click → nothing spoken.
- [ ] **Step 2: Run** `cd app && npx vitest run src/voice/ReadFirst.test.tsx`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `ReadFirst.tsx` as specified. In `ageModes.css` add `[data-age-mode='5-8'] [data-armed='true'] { outline: 4px solid var(--c-accent); outline-offset: 3px; }`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): read-first zone — first tap reads an option, second chooses`.

### Task 3: Words on every 5–8 option

**Files:**
- Create: `app/src/components/ActivityOption.tsx` + `ActivityOption.module.css`
- Modify: `app/src/screens/kid/KidHome.tsx` and `app/src/screens/kid/NewInvoice.tsx`. In 5–8, the tile grids become a one-column list of `ActivityOption`.
- Modify: give these picture-only controls a visible label in 5–8, as `<span aria-hidden="true">emoji</span><span>{label}</span>` under the picture:
  - `KidHome.tsx`: the 📷 camera link and the avatar link
  - `NewInvoice.tsx`: the ⬅️ back button and the 🏠 home link
  - `KidProfiles.tsx`: the ⬅️ back buttons
  - `KidShell.tsx`: the profile-switch link
- Test: `app/src/components/ActivityOption.test.tsx`, plus additions to `KidHome.test.tsx` and `NewInvoice.test.tsx`

**Interfaces:**
- Produces: `ActivityOption({ to, title, description, icon, category, price }: { to: string; title: string; description: string; icon?: string | null; category: Pillar; price: number }): JSX.Element`.
- It renders a `Link` with:
  - `aria-label={title}` and `data-speak={spokenActivity(title, description)}`
  - the `ActivityIcon` (size `lg`), `<Money amount={price}/>`, an `<h3>` with the title, and a `<p>` with the description, clamped to 2 lines with `-webkit-line-clamp: 2`. The `<p>` is omitted when the description is blank.
- Produces: `spokenActivity(title: string, description: string): string`. It returns `"title. description"`, or the title alone when the trimmed description is empty. It doesn't add a second period when the title already ends in `.`, `!` or `?`.

- [ ] **Step 1: Write the failing tests:**
  - `spokenActivity('Lee un libro', 'Con un adulto')` → `'Lee un libro. Con un adulto'`
  - `spokenActivity('¡Ordena!', 'Tu cuarto')` → `'¡Ordena! Tu cuarto'`
  - `spokenActivity('Lee', '  ')` → `'Lee'`
  - `ActivityOption` shows the title and description text and has the right `data-speak`.
  - The KidHome 5–8 tests (emulator, a kid born in 2020): the screen shows the text "Lee un libro y cuéntamelo" and its description, and a camera link with the visible text from `kidHome.showWhatIDid`.
  - The NewInvoice 5–8 activity step shows the activity's title and description text.
- [ ] **Step 2: Run** `cd app && npx vitest run src/components/ActivityOption.test.tsx`, then `npm run test:app`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** it. NewInvoice must now read `descriptionEs`/`descriptionEn` for the pillar's activities, alongside the title.
- [ ] **Step 4: Run** `npm run test:app`. Expected: PASS. Update any existing 5–8 test that found a tile only by its `aria-label`; the label is unchanged, so that should need no edits.
- [ ] **Step 5: Commit** `feat(app): at 5-8 every option shows its words — activities with title and description`.

### Task 4: Turn it on in the kid shell, with opt-outs

**Files:**
- Modify: `app/src/kid/KidShell.tsx`. Wrap the returned fragment (header, main, tabs) in `<ReadFirstZone enabled={ageMode === '5-8'}>`.
- Modify (spread `READ_FIRST_OFF`):
  - `app/src/components/MuteToggle.tsx`
  - the replay button in `KidShell.tsx`
  - the `Pig` button in `app/src/components/Pig.tsx`
  - the balance hero `button` in `app/src/screens/kid/KidHome.tsx`
  - the price-pile `Button`s in `app/src/screens/kid/NewInvoice.tsx`
- Test: `app/src/kid/KidShell.test.tsx`, `app/src/screens/kid/KidHome.test.tsx`, `app/src/screens/kid/NewInvoice.test.tsx` (emulator)

**Interfaces:** Consumes `ReadFirstZone` and `READ_FIRST_OFF` (Task 2), `installFakeSpeech` (Task 1), and the `data-speak` on `ActivityOption` (Task 3).

- [ ] **Step 1: Write the failing tests.** They render with `VoiceProvider` and an `es` fake voice, and the kid is seeded with `birthYear` 2020 (5–8):
  - KidShell `5-8 tab reads first`: click the "Mis facturas" tab → spoken `Mis facturas`, still on `/kid`. Click again → the invoices screen. Copy the label text from `es.json`.
  - KidShell `8-12 is unchanged`: a kid with birthYear 2016 → one click on the tab navigates and nothing is spoken.
  - KidShell `mute and replay act at once`: one click on mute → `aria-pressed="true"`, nothing spoken.
  - KidHome `activity says title and description`: seed an activity titled "Lee un libro y cuéntamelo" with the description "Léelo con un adulto". One click on it → spoken `Lee un libro y cuéntamelo. Léelo con un adulto`, with no navigation. A second click → the NewInvoice screen.
  - NewInvoice `pillar tile reads then opens`: one click on the "Aprender" tile → spoken and still on the pillar step. A second click → the activity step.
  - NewInvoice `price pile chooses on first tap`: one click selects it (`aria-pressed="true"`) and nothing goes to `spoken`.
- [ ] **Step 2: Run** `npm run test:app`. Expected: the new tests FAIL and the existing ones PASS. Existing tests install no fake speech, so their single taps still choose.
- [ ] **Step 3: Implement** the wrap and the opt-outs listed above.
- [ ] **Step 4: Run** `npm run test:app`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(app): at 5-8 every kid option reads itself before it is chosen`.

### Task 5: Verify and ship
- [ ] Run `npm run typecheck`, `npm test`, `npm run test:app` and `npm run test:e2e`. All must PASS. Headless Chromium lists no voices, so the e2e loop keeps one-tap behaviour and needs no change.
- [ ] Manual check in `npm run dev` on a phone-sized Chrome window with a 5–8 kid:
  - The tile is ringed and speaks in Spanish.
  - Muting brings back one-tap choosing.
  - Take a screenshot of the ringed tile showing its title and description.
- [ ] Push `feat/voice-options` and open the PR against `main` with the screenshot. Do not merge until the user says so.
