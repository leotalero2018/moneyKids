# Piggy Pop Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebrand the app as Piggy Pop and make the 5–8 kid flow usable by a child who cannot read: picture tiles, a talking pig (pre-generated ElevenLabs clips), kid voice notes, optional parent voice replies, coin-pile prices and a real approval celebration.

**Architecture:** All look changes stay token-driven (`tokens.css`, `ageModes.css`). Voice is a small client module (`app/src/voice/`) that plays committed audio clips listed in a manifest; spoken amounts are composed from number/currency fragments by a pure function. Voice notes reuse the photo path pattern (Storage file under the invoice prefix + a path field on the invoice), with rules extended for `voicePath`, `parentVoicePath`, activity `icon` and family `coinPiles`. No new callables, no backend secrets.

**Tech Stack:** React 18 + Vite PWA (vite-plugin-pwa/workbox), CSS modules, react-i18next, Firebase JS SDK (Firestore, Storage), Vitest + Testing Library against emulators, Playwright. New deps: `@fontsource/baloo-2` (app), `@resvg/resvg-js` (root devDependency, icon rasterizing). ElevenLabs is only called by an offline developer script.

**Spec:** `docs/superpowers/specs/2026-11-02-piggy-pop-redesign-design.md`

## Global Constraints

- All amounts are integer minor units. No float money math, no hardcoded `/100`; use `minorDigits(currency)` from `@money-kids/shared`.
- Components use tokens only; palette values live in `app/src/styles/tokens.css` and `app/src/styles/ageModes.css`.
- Palette start: pink `#ff7eb6`, deep pink `#d6336c`, purple `#b45cf2` (primary), deep purple `#8b3fc4`, bg gradient `#fff0f6 → #f3e8ff`, ink `#4a2b5e`. 12–16: bg `#2b1a3d`, surface `#3a2652`, ink `#f6eaff`. Tune only to pass WCAG AA (4.5:1 body text, 3:1 large text/controls).
- Font: Baloo 2 (600/800), self-hosted, cached by the service worker.
- No ElevenLabs key in the repo, the bundle, CI or the server. Committed clips only.
- The pig never speaks parent-written text.
- Voice notes: ≤ 30 s, one per invoice (`voicePath`) and one parent reply (`parentVoicePath`); Storage audio cap 2 MB; images keep 5 MB.
- **Do not add modules to `packages/shared`.** `functions/scripts/deploy-contract.mjs` fails the build if a shared module the bundle parses contributes zero bytes; everything new here is app-only, so it lives in `app/src`.
- Every existing suite keeps passing (`npm run typecheck`, `npm test -w @money-kids/shared`, `npm run test:rules`, `npm run test:functions`, `npm run test:app`, `npm run test:e2e`). Existing tests may be updated to the new UI, never deleted.
- Every picture-only control has an accessible name (`aria-label`), in both languages.
- `prefers-reduced-motion: reduce` disables mascot and coin animations.
- Use Node 20.11 (`nvm use 20.11`); CI and production run 20.
- No streak flame in this project (the spec left it to the builder; it waits for the streak-bonus project, which owns streak data).
- In 5–8 mode the pig narrates each screen and step automatically (`useNarration(…, { auto: true })`); in 8–12 and 12–16 it speaks only when tapped, except celebrations. After a successful send, every mode says `sent`.

## Review Focus

1. **Upgrading kid with old approvals:** the first time the new app runs on a device, already-approved invoices must not all celebrate at once → first run records them as seen silently. (Task 12)
2. **Audio blocked or muted:** iOS refuses playback before a gesture, or the kid muted → `say()` resolves without throwing and every screen still works silently. (Task 5)
3. **Missing clip / placeholder manifest / offline fetch failure** → that line is skipped silently; amount sentences fall back to `cheer_generic`, never a partial number. (Task 5)
4. **Microphone denied or `MediaRecorder` unavailable** → the recorder shows a crossed-out mic picture and the photo path still sends; no uncaught rejection. (Task 10)
5. **Old documents:** activity without `icon`, family without `coinPiles`, invoice without `voicePath` → pillar icon, currency default piles, no player. (Tasks 7, 9, 11)

---

## File Structure

| File | Responsibility |
|---|---|
| `app/src/lib/activityIcons.ts` | `ACTIVITY_ICONS` id list + emoji map |
| `app/src/lib/coinPiles.ts` | `CoinPiles` type, `defaultCoinPiles`, `isValidCoinPiles`, `coinPilesFor` |
| `app/src/components/ActivityIcon.tsx` | Renders an activity's icon, falling back to its pillar |
| `app/src/components/Logo.tsx`, `Pig.tsx` (+ `.module.css`) | Wordmark logo; mascot SVG with moods |
| `app/public/logo-mark.svg` | Source for PWA icons |
| `app/src/voice/lines.json` | Every clip id with `es`/`en` text (source for the generator) |
| `app/src/voice/amountClips.ts` | Amount → ordered clip ids, or `null` |
| `app/src/voice/VoiceContext.tsx` | `VoiceProvider`, `useVoice`, `useNarration`, mute |
| `app/src/components/MuteToggle.tsx` | Mute button |
| `scripts/generate-voice.mjs` | ElevenLabs or placeholder clip generation → `app/public/voice/` |
| `app/src/lib/voiceNotes.ts` | Upload/replace/remove a voice note on an invoice |
| `app/src/components/VoiceRecorder.tsx`, `VoiceNotePlayer.tsx` | Record ≤ 30 s; play a stored note |
| `app/src/components/CoinPile.tsx` | Picture of a pile for an amount (balance and price piles) |
| `app/src/kid/useApprovalCelebration.ts` | Finds not-yet-celebrated approvals per device |
| `app/src/components/Celebrate.tsx` | Rewritten: pig cheering, falling coins, spoken amount |
| `firestore.rules`, `storage.rules` | New fields and audio |

---

### Task 1: App-side domain helpers (activity icons, coin piles)

**Files:**
- Create: `app/src/lib/activityIcons.ts`, `app/src/lib/coinPiles.ts`
- Test: `app/src/lib/activityIcons.test.ts`, `app/src/lib/coinPiles.test.ts`
- Modify: `app/src/session/SessionContext.tsx` (`Family` gains `coinPiles?: CoinPiles`)

**Interfaces:**
- Produces:
  - `export const ACTIVITY_ICONS: readonly ActivityIconId[]` — exactly `['book','teach','lion','bulb','helping','broom','dishes','plant','dog','cat','paint','music','ball','bike','bed','tooth','shirt','trash','cook','star']`
  - `export type ActivityIconId = …` and `export const ICON_EMOJI: Record<ActivityIconId, string>` (`book 📚, teach 🧑‍🏫, lion 🦁, bulb 💡, helping 🤝, broom 🧹, dishes 🍽️, plant 🌱, dog 🐶, cat 🐱, paint 🎨, music 🎵, ball ⚽, bike 🚲, bed 🛏️, tooth 🪥, shirt 👕, trash 🗑️, cook 🍳, star ⭐`)
  - `export const PILLAR_ICON: Record<Pillar, ActivityIconId>` = `{learn:'book', courage:'lion', ideas:'bulb', help:'helping'}`
  - `export interface CoinPiles { small: number; medium: number; big: number }` (minor units)
  - `export function defaultCoinPiles(currency: string): CoinPiles`
  - `export function isValidCoinPiles(value: unknown): value is CoinPiles`
  - `export function coinPilesFor(family: { currency: string; coinPiles?: unknown }): CoinPiles` — stored value if valid, else default
  - `export const MAX_PILE_MINOR = 100_000_000`

- [ ] **Step 1: Write the failing tests**

```ts
// coinPiles.test.ts
expect(defaultCoinPiles('USD')).toEqual({ small: 100, medium: 300, big: 500 });
expect(defaultCoinPiles('COP')).toEqual({ small: 2000, medium: 5000, big: 10000 });
// other currencies: 1/3/5 major units, scaled by minorDigits
expect(defaultCoinPiles('EUR')).toEqual({ small: 100, medium: 300, big: 500 });
expect(defaultCoinPiles('CLP')).toEqual({ small: 1, medium: 3, big: 5 });
expect(isValidCoinPiles({ small: 1, medium: 2, big: 3 })).toBe(true);
expect(isValidCoinPiles({ small: 2, medium: 2, big: 3 })).toBe(false);      // strictly increasing
expect(isValidCoinPiles({ small: 0, medium: 2, big: 3 })).toBe(false);      // positive
expect(isValidCoinPiles({ small: 1.5, medium: 2, big: 3 })).toBe(false);    // integer
expect(isValidCoinPiles({ small: 1, medium: 2, big: 100_000_001 })).toBe(false);
expect(isValidCoinPiles({ small: 1, medium: 2, big: 3, huge: 4 })).toBe(false); // closed map
expect(coinPilesFor({ currency: 'COP' })).toEqual(defaultCoinPiles('COP'));
expect(coinPilesFor({ currency: 'COP', coinPiles: { small: 9, medium: 1, big: 2 } }))
  .toEqual(defaultCoinPiles('COP'));

// activityIcons.test.ts
expect(ACTIVITY_ICONS).toHaveLength(20);
for (const id of ACTIVITY_ICONS) expect(ICON_EMOJI[id]).toBeTruthy();
// parity with firestore.rules: the rules' icon list must equal ACTIVITY_ICONS
const rules = readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8');
const listed = /act\(\)\.icon in \[([^\]]+)\]/.exec(rules)![1]!.match(/'([^']+)'/g)!.map((s) => s.slice(1, -1));
expect(listed).toEqual([...ACTIVITY_ICONS]);
```

- [ ] **Step 2: Run** `npx vitest run src/lib/coinPiles.test.ts src/lib/activityIcons.test.ts` in `app/` → FAIL (modules missing). The parity test stays red until Task 2.
- [ ] **Step 3: Implement** both modules; COP override is explicit (`{2000,5000,10000}`), USD explicit (`{100,300,500}`), everything else `[1,3,5].map(m => m * 10 ** minorDigits(currency))`.
- [ ] **Step 4: Run** → coinPiles PASS; activityIcons parity still FAIL (expected until Task 2).
- [ ] **Step 5: Commit** `feat(app): activity icon set and coin pile helpers`

---

### Task 2: Rules for icon, coin piles, voice paths and audio

**Files:**
- Modify: `firestore.rules` (activities `actShapeOk`, family `update`, invoices kid edit/send lists, new parent-voice update rule), `storage.rules`
- Test: `packages/rules-tests/src/family.test.ts`, `invoices.test.ts`, `storage.test.ts`, and an activities case wherever activity rules are tested today (`invoices.test.ts` if that is where they live)

**Interfaces:**
- Produces Firestore fields: `activities.icon?: ActivityIconId`, `families.coinPiles?: CoinPiles`, `invoices.voicePath?: string | null` (kid), `invoices.parentVoicePath?: string` (parent)
- Path rule for both voice fields: string ≤ 300 chars matching `^families/{familyId}/kids/{invoice.kidId}/invoices/{invoiceId}/[^/]+$`

- [ ] **Step 1: Write the failing rules tests**

```ts
// activities
assertSucceeds(create activity with icon: 'dog')            // optional key, in set
assertSucceeds(create activity without icon)               // old shape still valid
assertFails(create activity with icon: 'unicorn')
// family coinPiles (parent update)
assertSucceeds(updateDoc(fam, { coinPiles: { small: 2000, medium: 5000, big: 10000 } }))
assertFails(updateDoc(fam, { coinPiles: { small: 5000, medium: 5000, big: 10000 } }))
assertFails(updateDoc(fam, { coinPiles: { small: 1, medium: 2, big: 3, x: 4 } }))
assertFails(kid updateDoc(fam, { coinPiles: … }))                // kids never write families
// kid voicePath
assertSucceeds(owner kid sets voicePath on own draft: `families/fam1/kids/k1/invoices/inv1/voice-a.webm`)
assertSucceeds(owner kid sets voicePath on returned and on countered)
assertSucceeds(owner kid sends draft with voicePath in the same update as status: 'sent')
assertFails(owner kid sets voicePath pointing at inv3 (sibling prefix) or 'families/fam1/x')
assertFails(owner kid sets voicePath on a sent invoice)
assertFails(owner kid sets parentVoicePath (any status))
// parent voice reply
assertSucceeds(parent sets parentVoicePath on a returned invoice, no other key changed)
assertSucceeds(parent sets parentVoicePath on a countered invoice)
assertFails(parent sets parentVoicePath on sent / approved / draft)
assertFails(parent sets parentVoicePath together with status or any other key)
assertFails(parent sets parentVoicePath outside the invoice prefix)
// storage
assertSucceeds(owner kid uploads 'voice-a.webm' with contentType 'audio/webm', 1 KB)
assertSucceeds(parent uploads 'reply-a.m4a' contentType 'audio/mp4' to a returned invoice)
assertFails(owner kid uploads audio of 2 MB + 1 byte)
assertFails(sibling kid reads the owner's audio)
assertFails(upload 'application/pdf')                      // unchanged
assertSucceeds(owner kid uploads a 3 MB image/png)          // images keep 5 MB
```

Seed a `returned` and a `countered` invoice for k1 alongside the existing `inv1/inv2/inv3` in each file's `beforeEach`.

- [ ] **Step 2: Run** `npm run test:rules` → the new cases FAIL.
- [ ] **Step 3: Amend the rules.**
  - `actShapeOk`: add `'icon'` to `hasOnly` only (not `hasAll`), plus `&& (!act().keys().hasAny(['icon']) || act().icon in [<the 20 ids from Task 1, in order>])`. Keep it written as `act().icon in [...]` on one logical list so Task 1's parity regex finds it.
  - Family `update`: add `&& (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['coinPiles']) || coinPilesOk(request.resource.data.coinPiles))` with `coinPilesOk` checking closed keys `small/medium/big`, ints, `0 < small < medium < big <= 100000000`.
  - Invoices: add `voicePathOk()` (absent, `null`, or the path rule) and add `'voicePath'` to all four kid `hasOnly` lists; call `voicePathOk()` in the kid edit and kid send rules.
  - New rule: parent `update` when `inv().status in ['returned','countered']`, `newInv().status == inv().status`, `affectedKeys().hasOnly(['parentVoicePath'])`, path rule holds.
  - `storage.rules` write condition: `request.resource == null || (contentType image/.* && size <= 5 MB) || (contentType audio/.* && size <= 2 * 1024 * 1024)`.
- [ ] **Step 4: Run** `npm run test:rules` → all PASS (including the existing 101). Run `npx vitest run src/lib/activityIcons.test.ts` in `app/` → parity PASS.
- [ ] **Step 5: Commit** `feat(rules): activity icons, coin piles, voice note paths, audio uploads`

---

### Task 3: Brand foundation — tokens, font, buttons, logo, app icons

**Files:**
- Modify: `app/src/styles/tokens.css`, `app/src/styles/ageModes.css`, `app/src/styles/global.css`, `app/src/components/Button.module.css`, `app/vite.config.ts` (manifest `theme_color '#b45cf2'`, `background_color '#fff0f6'`), `app/src/main.tsx` (import `@fontsource/baloo-2/600.css` and `/800.css`), `scripts/make-icons.mjs` (rewrite: rasterize `app/public/logo-mark.svg` with `@resvg/resvg-js` to 192, 512 and 180 `apple-touch-icon.png`)
- Create: `app/public/logo-mark.svg`, `app/src/components/Logo.tsx`, `app/src/styles/contrast.test.ts`

**Interfaces:**
- Produces tokens (new names other tasks use): `--c-pink`, `--c-pink-deep`, `--c-accent` (= purple), `--c-accent-deep`, `--c-bg-gradient`, `--c-coin` (`#ffc83d`), `--shadow-press` (`0 4px 0 var(--c-accent-deep)`), `--f-stack: "Baloo 2", system-ui, sans-serif`, `--motion-ok: 1` (0 under reduced motion).
- `export function Logo({ variant }: { variant: 'full' | 'mark' })` — SVG with `role="img"` and `aria-label="Money Kids"`.

- [ ] **Step 1: Write the failing contrast test** — parse `tokens.css` and `ageModes.css` with a regex for `--name: #hex;`, compute WCAG contrast, and assert:

```ts
expect(contrast(tok.root['--c-ink'], tok.root['--c-bg'])).toBeGreaterThanOrEqual(4.5);
expect(contrast(tok.root['--c-accent-ink'], tok.root['--c-accent'])).toBeGreaterThanOrEqual(4.5);
expect(contrast(tok.root['--c-ink-soft'], tok.root['--c-surface'])).toBeGreaterThanOrEqual(4.5);
expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-bg'])).toBeGreaterThanOrEqual(4.5);
expect(contrast(tok['12-16']['--c-ink'], tok['12-16']['--c-surface'])).toBeGreaterThanOrEqual(4.5);
```

(`--c-bg` is the solid fallback `#fff0f6`; the gradient lives in `--c-bg-gradient`.)
- [ ] **Step 2: Run** `npx vitest run src/styles/contrast.test.ts` → FAIL (old palette lacks keys / white-on-`#b45cf2` is ~3.9:1).
- [ ] **Step 3: Implement** the palette; darken the primary until white text passes (e.g. purple `#9b3fd9`-ish); keep the pink/purple identity. 12–16 block in `ageModes.css` redeclares bg/surface/ink/line. Buttons: pill radius, `box-shadow: var(--shadow-press)`, `:active` translates 2px down and drops the shadow. `body { background: var(--c-bg-gradient), var(--c-bg); font-family: var(--f-stack); }`. Install `@fontsource/baloo-2` in `app`, `@resvg/resvg-js` at the root as devDependency. Draw `logo-mark.svg` (pink piggy bank on a purple rounded square, matching the brainstorm mockup B). Run `npm run icons` (or `node scripts/make-icons.mjs`).
- [ ] **Step 4: Verify** contrast test PASS; `file app/public/icon-192.png app/public/icon-512.png app/public/apple-touch-icon.png` reports 192×192, 512×512, 180×180; `npm run test:app` PASS (fix snapshot/text assertions only).
- [ ] **Step 5: Commit** `feat(app): Piggy Pop palette, Baloo 2, pressable buttons, logo and icons`

---

### Task 4: The pig mascot

**Files:**
- Create: `app/src/components/Pig.tsx`, `app/src/components/Pig.module.css`, `app/src/components/Pig.test.tsx`

**Interfaces:**
- Produces `export type PigMood = 'idle' | 'talking' | 'cheering' | 'thinking' | 'sad'` and `export function Pig({ mood = 'idle', size = 64, onTap, label }: { mood?: PigMood; size?: number; onTap?: () => void; label: string })` — renders a `<button>` when `onTap` is given (accessible name = `label`), else an `<svg role="img">`; sets `data-mood`.

- [ ] **Step 1: Failing test:** renders with `role="button"` and the given name when `onTap` is passed and calls it on click; renders `role="img"` without `onTap`; `data-mood="cheering"` reflects the prop.
- [ ] **Step 2: Run** `npx vitest run src/components/Pig.test.tsx` → FAIL.
- [ ] **Step 3: Implement** one SVG with mood-specific eyes/mouth paths; CSS keyframes: `talking` bob, `cheering` jump, `thinking` tilt; all inside `@media (prefers-reduced-motion: no-preference)`. Sad = kind, droopy ears, never angry.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(app): pig mascot component`

---

### Task 5: Voice engine — line inventory, amount composition, playback, mute

**Files:**
- Create: `app/src/voice/lines.json`, `app/src/voice/amountClips.ts`, `app/src/voice/amountClips.test.ts`, `app/src/voice/VoiceContext.tsx`, `app/src/voice/VoiceContext.test.tsx`, `app/src/components/MuteToggle.tsx`
- Modify: `app/src/App.tsx` (wrap in `<VoiceProvider>`)

**Interfaces:**
- `lines.json`: `{ "<clipId>": { "es": string, "en": string } }`. Fixed line ids (wording is the builder's call, warm, short, never scolding): `home_welcome`, `home_balance_lead` ("You have"), `new_pick_activity`, `new_pick_price`, `new_photo`, `new_record`, `new_send`, `sent`, `returned`, `countered`, `parent_message`, `cheer_approved`, `cheer_generic`, `oops`, `mic_unavailable`, `lead_you_got` ("You got"), `lead_and` ("and"), `went_to_savings` ("went to your savings!"), `pile_small`, `pile_medium`, `pile_big` (names only; amounts are composed). Fragments: `n0`…`n99`, `h1`…`h9`, `h1_exact`, `thousand`, `and`, `cur_USD_one`, `cur_USD_many`, `cur_COP_one`, `cur_COP_many`, `cents_one`, `cents_many`. **Spanish numbers ending in 1 are written in the apocopated form** (`n1` "un", `n21` "veintiún", `n31` "treinta y un"), because every number here precedes a noun or "mil". Spanish `h1` = "ciento", `h1_exact` = "cien", `h5` = "quinientos", etc.; English `h1` = "one hundred" and `h1_exact` = "one hundred".
- `export function amountClips(minor: number, currency: string, lang: 'es' | 'en'): string[] | null` — `null` for unsupported currency (anything but USD, COP), negative/non-integer input, or major part > 999 999.
- `export function celebrationClips(net: number, savings: number, currency: string, lang): string[]` — `['lead_you_got', ...amountClips(net), ...(savings > 0 ? ['lead_and', ...amountClips(savings), 'went_to_savings'] : [])]`, or `['cheer_generic']` if any `amountClips` returns `null`.
- `export interface VoicePlayer { play(urls: string[]): Promise<void>; stop(): void }`
- `export function VoiceProvider({ children, player?, manifestUrl = '/voice/manifest.json' })`
- `export function useVoice(): { say(clips: string | string[]): Promise<void>; muted: boolean; setMuted(m: boolean): void; unlock(): void }`
- `export function useNarration(clip: string, opts?: { auto: boolean }): () => void` — returns a replay function; if `opts.auto` is true it says the clip once on mount.
- Manifest format (written by Task 6): `{ "es/<clipId>": "voice/es/<clipId>.<ext>", "en/<clipId>": … }`.

- [ ] **Step 1: Failing tests — `amountClips.test.ts`, exactly these:**

```ts
expect(amountClips(7000, 'COP', 'es')).toEqual(['n7', 'thousand', 'cur_COP_many']);
expect(amountClips(1, 'COP', 'es')).toEqual(['n1', 'cur_COP_one']);
expect(amountClips(21000, 'COP', 'es')).toEqual(['n21', 'thousand', 'cur_COP_many']);
expect(amountClips(100000, 'COP', 'es')).toEqual(['h1_exact', 'thousand', 'cur_COP_many']);
expect(amountClips(150, 'COP', 'es')).toEqual(['h1', 'n50', 'cur_COP_many']);
expect(amountClips(1001, 'COP', 'es')).toEqual(['thousand', 'n1', 'cur_COP_many']);
expect(amountClips(1000, 'COP', 'en')).toEqual(['n1', 'thousand', 'cur_COP_many']);
expect(amountClips(250, 'USD', 'en')).toEqual(['n2', 'cur_USD_many', 'and', 'n50', 'cents_many']);
expect(amountClips(101, 'USD', 'en')).toEqual(['n1', 'cur_USD_one', 'and', 'n1', 'cents_one']);
expect(amountClips(100, 'USD', 'en')).toEqual(['n1', 'cur_USD_one']);
expect(amountClips(5, 'USD', 'en')).toEqual(['n5', 'cents_many']);
expect(amountClips(11500, 'USD', 'es')).toEqual(['h1', 'n15', 'cur_USD_many']);
expect(amountClips(0, 'COP', 'es')).toEqual(['n0', 'cur_COP_many']);
expect(amountClips(1_000_000, 'COP', 'es')).toBeNull();
expect(amountClips(500, 'EUR', 'en')).toBeNull();
expect(amountClips(1.5, 'COP', 'es')).toBeNull();
expect(celebrationClips(7000, 2000, 'COP', 'es')).toEqual(
  ['lead_you_got', 'n7', 'thousand', 'cur_COP_many', 'lead_and', 'n2', 'thousand', 'cur_COP_many', 'went_to_savings']);
expect(celebrationClips(500, 0, 'EUR', 'en')).toEqual(['cheer_generic']);
// every id amountClips can emit, and every fixed id, exists in lines.json for both languages
for (const id of allEmittableIds()) { expect(lines[id]?.es).toBeTruthy(); expect(lines[id]?.en).toBeTruthy(); }
```

`allEmittableIds()` is a test helper enumerating `n0..n99, h1..h9, h1_exact, thousand, and, cur_*_{one,many}, cents_*` plus the fixed ids.

**Failing tests — `VoiceContext.test.tsx`** with a fake player recording `play` calls and a stubbed `fetch` for the manifest:
- `say('home_welcome')` in `es` plays `['/voice/es/home_welcome.mp3']`.
- `say([...])` with one id missing from the manifest plays the others and resolves.
- When muted, `say` resolves and the player is never called; `muted` persists under localStorage key `mk.voice.muted` across a remount; a throwing `localStorage` does not break rendering.
- A player whose `play` rejects (`NotAllowedError`) → `say` still resolves; no unhandled rejection.
- Manifest fetch failure → `say` resolves silently.
- `useNarration('new_photo', { auto: true })` plays once on mount, not again on re-render.

- [ ] **Step 2: Run** `npx vitest run src/voice` → FAIL.
- [ ] **Step 3: Implement.** `amountClips`: split `minor` into `major = Math.trunc(minor / 10 ** minorDigits(currency))` and `cents = minor % 10 ** minorDigits(currency)`; `words(n)` for `0 < n < 1000`: hundreds digit `d` → `n === 100 ? 'h1_exact' : 'h' + d`, then `n % 100` → `'n' + rest` if non-zero; for `n ≥ 1000`: thousands group `t` → Spanish `t === 1` emits only `'thousand'`, otherwise `[...words(t), 'thousand']`, then `words(n % 1000)` if non-zero. Currency word `one` iff `major === 1`; omit the major part entirely when `major === 0 && cents > 0`; append `['and', ...words(cents), cents === 1 ? 'cents_one' : 'cents_many']` when `cents > 0 && major > 0`. Default player: one `HTMLAudioElement` reused, playing URLs sequentially; `unlock()` plays a silent buffer from the first pointerdown on the kid shell (iOS gesture rule). Language from `i18n.language`.
- [ ] **Step 4: Run** → PASS. `MuteToggle` renders a 🔊/🔇 button with `aria-label` from i18n keys `voice.mute` / `voice.unmute` (add to `en.json` and `es.json`).
- [ ] **Step 5: Commit** `feat(app): voice engine with composed amounts and mute`

---

### Task 6: Clip generation and offline caching

**Files:**
- Create: `scripts/generate-voice.mjs`, `app/public/voice/manifest.json` and placeholder clips under `app/public/voice/{es,en}/`, `app/src/voice/manifest.test.ts`
- Modify: root `package.json` (script `"voice": "node scripts/generate-voice.mjs"`), `app/vite.config.ts` (`globPatterns` add `mp3,wav` and include `voice/manifest.json`; set `maximumFileSizeToCacheInBytes` only if a clip exceeds the default), `README.md` (a short "Pig voice" section)

**Interfaces:**
- CLI: `node scripts/generate-voice.mjs [--placeholder] [--only <clipId>…]`
  - Real mode needs `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` in the environment (exit 1 with a clear message if missing), calls the ElevenLabs text-to-speech endpoint with model `eleven_multilingual_v2`, writes `app/public/voice/<lang>/<id>.mp3`.
  - `--placeholder` needs no key and writes a short 16-bit mono WAV tone per clip (`<id>.wav`), pitch varied per clip so they are distinguishable and obviously fake.
  - Writes `app/public/voice/manifest.json` (format in Task 5) and `app/public/voice/.hashes.json` (`{ "<lang>/<id>": sha256(text + voiceId) }`); real mode skips clips whose hash is unchanged.

- [ ] **Step 1: Failing test `manifest.test.ts`:** every id in `lines.json` has `es/<id>` and `en/<id>` entries in `app/public/voice/manifest.json`, and each referenced file exists on disk.
- [ ] **Step 2: Run** `npx vitest run src/voice/manifest.test.ts` → FAIL (no manifest).
- [ ] **Step 3: Implement** the script; run `npm run voice -- --placeholder`; commit the WAVs and manifest.
- [ ] **Step 4: Verify** manifest test PASS; `npm run build:app` succeeds and `app/dist/sw.js` lists `voice/es/home_welcome.wav`.
- [ ] **Step 5: Commit** `feat: voice clip generator (ElevenLabs or placeholder) and offline caching`

The product owner later runs `ELEVENLABS_API_KEY=… ELEVENLABS_VOICE_ID=… npm run voice` and commits the MP3s; nothing else changes.

---

### Task 7: Kid home and shell redesign

**Files:**
- Create: `app/src/components/ActivityIcon.tsx`, `app/src/components/CoinPile.tsx`
- Modify: `app/src/kid/KidShell.tsx` (logo header with `Pig` and `MuteToggle`; call `unlock()` on first `pointerdown`), `app/src/screens/kid/KidHome.tsx`, `KidHome.module.css`, `KidHome.test.tsx`, `app/src/components/BottomTabs.tsx` (icon + label tabs), i18n files

**Interfaces:**
- Consumes: `ICON_EMOJI`, `PILLAR_ICON` (Task 1), `Pig` (Task 4), `useVoice`, `useNarration`, `amountClips` (Task 5)
- Produces:
  - `export function ActivityIcon({ icon, category, size }: { icon?: string | null; category: Pillar; size?: 'sm' | 'lg' })` — unknown or missing icon falls back to `PILLAR_ICON[category]`; `aria-hidden`.
  - `export function CoinPile({ amount, currency }: { amount: number; currency: string })` — 1–8 coin/bill glyphs scaled by `amount` relative to the major unit (deterministic: `count = clamp(ceil(log10(major + 1) * 2), 1, 8)`), `aria-hidden`; the number is rendered separately with `<Money>`.

- [ ] **Step 1: Failing tests (`KidHome.test.tsx`, 5–8 mode via `ageModeOverride: '5-8'`):**
  - activities render as tiles: a link with the activity title as accessible name, showing the price, **no visible title text** (`queryByText(title)` is null).
  - an activity without `icon` shows its pillar emoji; one with `icon: 'dog'` shows 🐶.
  - a big link "📷" to `/kid/new` (accessible name from `kidHome.showWhatIDid`).
  - with a fake voice player, mounting the home plays `home_welcome` once; tapping the balance plays `home_balance_lead` + the amount clips.
  - in `8-12` the list shows titles (current behaviour), and nothing auto-plays.
- [ ] **Step 2: Run** `npm run test:app -- KidHome` (or the workspace vitest filter) → FAIL.
- [ ] **Step 3: Implement** per the brainstorm mockups: 5–8 = pig + coin-pile balance card + 2-column tiles + giant camera link; 8–12 = balance card "In my piggy", savings line, list; 12–16 = gradient balance card, denser list. Auto-narration only when `ageMode === '5-8'`.
- [ ] **Step 4: Run** → PASS; the rest of `test:app` still PASS.
- [ ] **Step 5: Commit** `feat(app): Piggy Pop kid home with picture tiles and narration`

---

### Task 8: Activity icons on the parent side

**Files:**
- Modify: `app/src/lib/catalog.ts` (`CatalogEntry.icon: ActivityIconId`, an icon for every starter entry, written on seed), `app/src/screens/Activities.tsx` (icon picker on create/edit), `Activities.test.tsx`, `app/src/lib/catalog.test.ts`

**Interfaces:**
- Consumes: `ACTIVITY_ICONS`, `ICON_EMOJI` (Task 1)
- Produces: activity documents with `icon` written by both seeding and the form.

- [ ] **Step 1: Failing tests:** every `STARTER_CATALOG` entry has an `icon` in `ACTIVITY_ICONS`; seeding writes `icon`; the activity form shows a radio group (`role="radiogroup"`, name from `activities.icon`) of the 20 icons, defaults to the pillar's icon when the pillar changes and the parent has not picked one, and saving writes the picked `icon`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run test:app` → PASS.
- [ ] **Step 5: Commit** `feat(app): parents pick a picture for each activity`

---

### Task 9: Coin piles — settings and the 5–8 price step

**Files:**
- Modify: `app/src/screens/Settings.tsx` (+ test file `Settings.test.tsx`, create if absent), `app/src/screens/kid/NewInvoice.tsx`, `NewInvoice.test.tsx`, i18n files

**Interfaces:**
- Consumes: `coinPilesFor`, `isValidCoinPiles` (Task 1), `CoinPile` (Task 7), `useVoice`/`amountClips` (Task 5), `ActivityIcon` (Task 7)
- Produces: `families/{id}.coinPiles` written by Settings.

- [ ] **Step 1: Failing tests:**
  - Settings: a "Coin piles" card shows three amount inputs prefilled from `coinPilesFor(family)`; saving `2000/5000/10000` writes `coinPiles` in minor units via `parseMajor`; `5000/5000/10000` shows `settings.coinPilesInvalid` and writes nothing.
  - NewInvoice 5–8, free-form: shows the four pillar pictures, then three pile buttons whose accessible names are the formatted amounts from the family's `coinPiles` (or defaults); tapping a pile speaks its amount; `PRICE_CHOICES` is gone.
  - NewInvoice 5–8 from an activity (`?activity=id`): no pillar and no price step; the draft's `requestedAmount` equals the activity's `suggestedPrice`.
  - NewInvoice 8–12: unchanged typed price (existing tests stay green).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; keep the existing draft-first flow. Narration: `new_pick_activity` on the pillar step and `new_pick_price` on the pile step, auto only in 5–8.
- [ ] **Step 4: Run** `npm run test:app` → PASS.
- [ ] **Step 5: Commit** `feat(app): coin-pile prices for young kids, set by parents`

---

### Task 10: Kid voice notes

**Files:**
- Create: `app/src/lib/voiceNotes.ts`, `app/src/lib/voiceNotes.test.ts`, `app/src/components/VoiceRecorder.tsx`, `app/src/components/VoiceRecorder.test.tsx`, `app/src/components/VoiceNotePlayer.tsx`
- Modify: `app/src/lib/invoiceActions.ts` (`InvoiceDoc` gains `voicePath?: string | null; parentVoicePath?: string`), `app/src/screens/kid/NewInvoice.tsx` (record step after photos; send needs ≥1 photo **or** a voice note in 5–8), `app/src/screens/kid/InvoiceNegotiation.tsx` (re-record while returned/countered), i18n files

**Interfaces:**
- `export const MAX_VOICE_SECONDS = 30; export const MAX_VOICE_BYTES = 2 * 1024 * 1024;`
- `export function pickRecordingMimeType(isSupported: (t: string) => boolean): string | null` — first supported of `['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']`.
- `export function extensionFor(mime: string): 'm4a' | 'webm' | 'ogg'`
- `export async function attachVoiceNote(fb: FirebaseBundle, args: { familyId: string; kidId: string; invoiceId: string; blob: Blob; field: 'voicePath' | 'parentVoicePath'; previous?: string | null }): Promise<string>` — uploads to `families/{f}/kids/{k}/invoices/{i}/{field === 'voicePath' ? 'voice' : 'reply'}-{uuid}.{ext}` with the blob's content type, writes the field, then deletes `previous` (ignore delete errors); deletes the new object if the field write fails (same pattern as `uploadInvoicePhoto`). Throws if `blob.size > MAX_VOICE_BYTES` or the type is not `audio/*`.
- `export async function removeVoiceNote(fb, args: { familyId: string; invoiceId: string; path: string }): Promise<void>` — sets `voicePath: null`, then deletes the object.
- `export function VoiceRecorder({ onRecorded, disabled }: { onRecorded(blob: Blob): void; disabled?: boolean })` — big round record/stop button, visible seconds counter, auto-stop at 30 s, preview playback before `onRecorded`; when `MediaRecorder` is missing or `getUserMedia` rejects, renders a disabled crossed-out mic with `aria-label` from `voice.micUnavailable` and plays `mic_unavailable`.
- `export function VoiceNotePlayer({ path, autoPlayKey }: { path: string; autoPlayKey?: string })` — resolves `getDownloadURL`, big ▶ button; if `autoPlayKey` is set and localStorage has no `mk.heard.<autoPlayKey>`, plays once and records it.

- [ ] **Step 1: Failing tests:**
  - `voiceNotes.test.ts` (emulator): kid attaches a 1 KB `audio/webm` blob to own draft → `voicePath` set to a path under the invoice prefix ending `.webm`, object readable; attaching again replaces `voicePath` and the previous object is gone; a 2 MB + 1 blob rejects before upload; `image/png` rejects; `removeVoiceNote` clears the field.
  - `pickRecordingMimeType(t => t === 'audio/webm')` → `'audio/webm'`; nothing supported → `null`.
  - `VoiceRecorder.test.tsx` with a stub `MediaRecorder`: start → counter visible → stop → `onRecorded` receives the blob; fake timers to 30 s auto-stops; `getUserMedia` rejecting → crossed-out mic, no unhandled rejection.
  - `NewInvoice.test.tsx` 5–8: send disabled with no photo and no voice note; enabled after a voice note only; enabled after a photo only.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Upload failures show the existing error banner with a retry button that re-runs `attachVoiceNote` with the blob still in memory (no persistence across reload, per spec).
- [ ] **Step 4: Run** `npm run test:app` → PASS.
- [ ] **Step 5: Commit** `feat(app): kids record a voice note on an invoice`

---

### Task 11: Parent voice replies and voice-note playback

**Files:**
- Modify: `app/src/screens/InvoiceDetail.tsx` (+ its test, create `InvoiceDetail.test.tsx` if absent), `app/src/screens/kid/InvoiceNegotiation.tsx`, `InvoiceNegotiation.test.tsx`, i18n files

**Interfaces:**
- Consumes: `attachVoiceNote`, `VoiceRecorder`, `VoiceNotePlayer` (Task 10), `Pig`, `useNarration` (Tasks 4–5)

- [ ] **Step 1: Failing tests:**
  - InvoiceDetail: an invoice with `voicePath` shows a play button (`review.voiceNote`); without it, none.
  - Parent records a reply, then taps Return → after `returnInvoice` resolves, `parentVoicePath` is set; same for Counter. If the upload fails, the invoice is still returned and a retry for the reply is offered.
  - Return/Counter with no recording works exactly as today.
  - InvoiceNegotiation (kid, returned with `parentVoicePath`): shows the pig with the `parent_message` line and a big play button; in 5–8 it auto-plays once (`mk.heard.<invoiceId>:<path>` set; a remount does not replay); in 8–12 it does not auto-play.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** The recorded blob is held in component state until the transition succeeds, then uploaded with `field: 'parentVoicePath'`, `kidId: invoice.kidId`.
- [ ] **Step 4: Run** `npm run test:app` → PASS.
- [ ] **Step 5: Commit** `feat(app): parents can answer with a voice reply`

---

### Task 12: Approval celebration

**Files:**
- Create: `app/src/kid/useApprovalCelebration.ts`, `app/src/kid/useApprovalCelebration.test.tsx`, `app/src/components/Celebrate.module.css` (rewrite)
- Modify: `app/src/components/Celebrate.tsx`, `app/src/screens/kid/KidHome.tsx`, `app/src/screens/kid/InvoiceNegotiation.tsx`

**Interfaces:**
- `export function useApprovalCelebration(args: { familyId: string; kidId: string; invoices: { id: string; status: string; netAmount?: number; approvedAmount?: number; deductions?: DeductionLine[] }[]; loading: boolean }): { pending: { net: number; savings: number } | null; dismiss(): void }`
  - Seen set stored in localStorage key `mk.celebrated.<familyId>.<kidId>` as a JSON array of invoice ids.
  - **No key yet** (first run on this device) → store all currently approved ids, return `pending: null`.
  - Otherwise `pending` sums `netAmount` and the `savings`-destination deduction amounts over approved ids not in the set; `dismiss()` adds them. `null` when nothing new or while `loading`.
  - Throwing localStorage → behaves as "nothing pending" and never throws.
- `export function Celebrate({ net, savings, currency, onDone }: { net: number; savings: number; currency: string; onDone?(): void })` — overlay with `<Pig mood="cheering">`, falling coins (none under reduced motion), `role="status"` text, and `say(['cheer_approved', ...celebrationClips(net, savings, currency, lang)])`; tap or 4 s → `onDone`.

- [ ] **Step 1: Failing tests:**
  - first run with two approved invoices → `pending` null and both ids stored.
  - after that, a third approved invoice (net 7000, savings deduction 2000, COP) → `pending` = `{ net: 7000, savings: 2000 }`; after `dismiss()`, null; a remount stays null.
  - two new approvals at once → one combined `pending` with summed amounts.
  - `Celebrate` with a fake player plays `cheer_approved` then `lead_you_got n7 thousand cur_COP_many lead_and n2 thousand cur_COP_many went_to_savings` (as URLs).
  - KidHome shows `Celebrate` when `pending` is set; opening an approved invoice in `InvoiceNegotiation` still shows its own celebration for that invoice.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**, reusing KidHome's existing `mine` query (it is already kidId-constrained).
- [ ] **Step 4: Run** `npm run test:app` → PASS.
- [ ] **Step 5: Commit** `feat(app): celebrate new approvals with the pig and a spoken amount`

---

### Task 13: Parent restyle, e2e and full verification

**Files:**
- Modify: parent screens' CSS modules as needed (`Inbox`, `InvoiceDetail`, `Kids`, `Payouts`, `Settings`, `SignIn`, `CreateFamily`) to use the new tokens and `<Logo variant="full">` in the parent header; `app/src/screens/kid/KidInvoices.*` (pay stub and 12–16 stats restyled), `e2e/playwright.config.ts`, `e2e/invoice-loop.spec.ts`

- [ ] **Step 1: Failing e2e step:** in `playwright.config.ts` add `launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }` and `permissions: ['microphone']`; in the invoice-loop test, after the photo, the kid records a voice note for ~2 s and sends; the parent's invoice detail shows the voice-note play button.
- [ ] **Step 2: Run** `npm run test:e2e` → FAIL on the new step until the selectors match; fix selectors only.
- [ ] **Step 3: Restyle** parent screens: same tokens, no pig animation, no voice, denser lists, logo in the header.
- [ ] **Step 4: Full verification** — all must pass:

```bash
npm run typecheck
npm test -w @money-kids/shared
npm run test:rules
npm run test:functions
npm run test:staging
npm run test:app
npm run build:app
npm run build:deploy -w @money-kids/functions   # proves no shared-module byte-guard regression
npm run test:e2e
```

Manual check on a real phone (dev server over LAN): iPhone Safari plays a voice note recorded on Android Chrome and vice versa; the pig speaks after the first tap on iOS.
- [ ] **Step 5: Commit** `feat(app): Piggy Pop parent screens and voice-note e2e`
