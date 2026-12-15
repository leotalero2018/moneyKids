# Adventure Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 🗺️ tab where each approved activity moves the kid's avatar one stop along a winding trail, and every 5th stop unlocks a special avatar.

**Architecture:** The approval transaction adds one to `mapSteps` on the kid document; that single number is the whole state. Firestore rules compare a special avatar's threshold with it. On the phone, pure functions turn `mapSteps` plus the kid's invoices into a trail, one hook decides what to animate or celebrate, and an SVG/React screen draws it.

**Tech Stack:** React 18 + Vite, react-router v6, react-i18next, Firestore + Functions v2, Vitest + Testing Library, Firebase emulators, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-adventure-map-design.md`

**Ships as two PRs.** Merging to main deploys everything at once, so PR 1 (Tasks 1–3: server, rules, backfill) deploys first, then the backfill runs, then PR 2 (Tasks 4–8: the app). Otherwise a kid with 40 approvals could open the map before the backfill and start at zero.

## Global Constraints

- Rewards are fun only. Nothing here changes balances, the ledger, or what `approveInvoice` / `acceptCounterOffer` return.
- `mapSteps`: integer, server-only. Every approval is one step, whatever its price and whether or not it repeats.
- A milestone is every 5th step. Special avatar *n* needs `mapSteps >= 5 × n`.
- Today's 30 avatars stay free and no kid loses one.
- The map never moves backwards.
- No parent screen's code changes.
- The map renders from the Firestore cache and never waits on the network.
- All copy in Spanish and English. Colours come from `app/src/styles/tokens.css`.
- `prefers-reduced-motion: reduce`: no hops and no bobbing, just the final position.
- 5–8: the pig speaks automatically. 8–12: only when tapped. 12–16: no pig and no pig voice, flat stops, "Nivel N" in place of 🎁.
- Local test runs on Node 25+ need `NODE_OPTIONS=--no-experimental-webstorage` (CI uses Node 22).

## Review Focus

1. **Several approvals since the last visit** (parent approves 10 at once): the avatar hops at most the last 5 stops, and every avatar unlocked on the way is revealed together. Test in Task 5.
2. **Two kids sharing a phone:** one kid's progress or party never shows for the other. Test in Task 5.
3. **Phone storage blocked or corrupt:** the map shows the current position with no party and no crash. Test in Task 5.
4. **Offline when tapping "Ponérmelo":** the party closes at once instead of waiting for the server. Test in Task 7.
5. **`mapSteps` and the cached invoices disagree, or `mapSteps` is missing:** the trail follows `mapSteps` (missing = 0) and draws stops without a known pillar in a neutral colour. Tests in Tasks 4 and 7.

---

## PR 1: the server keeps score

### Task 1: Each approval adds a step

**Files:**
- Modify: `functions/src/approval.ts` (the final `tx.update(kidRef, …)`)
- Test: `functions/src/approval.test.ts`, `functions/src/counterOffer.test.ts`

**Interfaces:**
- Produces: `mapSteps: number` on `families/{f}/kids/{k}`, +1 per approval.

- [ ] **Step 1: Write the failing tests**

In `approval.test.ts`, using the file's `seedInvoice`, `parentAuth` and `kidAuth`:

```ts
const steps = async () => (await db.doc('families/fam1/kids/k1').get()).get('mapSteps');

it('an approval is one step on the map, starting from a kid with none', async () => {
  await approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'inv1' });
  expect(await steps()).toBe(1);
});

it('a refused second approval adds no step', async () => {
  await approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'inv1' });
  await expect(approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'inv1' })).rejects.toThrow();
  expect(await steps()).toBe(1);
});

it('an approval worth 0 is still a step', async () => {
  await seedInvoice(false, { requestedAmount: 0 });
  await approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'inv1' });
  expect(await steps()).toBe(1);
});
```

In `counterOffer.test.ts`, set `mapSteps: 4` on the kid before accepting:

```ts
it('accepting a counter-offer is one step on the map', async () => {
  await db.doc('families/fam1/kids/k1').update({ mapSteps: 4 });
  await acceptCounterOfferCore(db, kidAuth, { familyId: 'fam1', invoiceId: 'inv1' });
  expect((await db.doc('families/fam1/kids/k1').get()).get('mapSteps')).toBe(5);
});
```

- [ ] **Step 2: Run them.** `npm run test:functions`. Expected: the 4 new tests FAIL (`undefined`, or 4 instead of 5).
- [ ] **Step 3: Add `mapSteps: FieldValue.increment(1)`** to the existing `tx.update(kidRef, …)`. No other read, write or return value changes. If the 0-value test fails because approval refuses 0, delete that test; do not change approval.
- [ ] **Step 4: Run again.** Expected: PASS, with every older test unchanged.
- [ ] **Step 5: Commit** `feat(functions): each approval adds a map step`

### Task 2: Rules protect the score and the special avatars

**Files:**
- Modify: `firestore.rules` (`match /kids/{kidId}`), `app/src/lib/avatars.ts`, `app/src/i18n/es.json`, `app/src/i18n/en.json`
- Test: `packages/rules-tests/src/family.test.ts`, `app/src/lib/avatars.test.ts`

**Interfaces:**
- Produces, from `app/src/lib/avatars.ts`:
  - `STEPS_PER_MILESTONE = 5`
  - `SPECIAL_AVATARS` (`as const`, in milestone order): `robot 🤖, peacock 🦚, whale 🐳, alien 👽, flamingo 🦩, genie 🧞, eagle 🦅, hedgehog 🦔, ghost 👻, parrot 🦜, elf 🧝, crown 👑`
  - `type SpecialAvatarId`, `SPECIAL_AVATAR_IDS: SpecialAvatarId[]`, `type AnyAvatarId = AvatarId | SpecialAvatarId`
  - `isSpecialAvatar(value: unknown): value is SpecialAvatarId`
  - `stepsFor(id: SpecialAvatarId): number` (robot 5 … crown 60)
  - `milestoneAvatar(milestone: number): SpecialAvatarId | null` (1 → `'robot'`, 13 → `null`)
  - `avatarEmoji(value)` also returns special emoji. `AVATARS`, `AVATAR_IDS` and `isAvatar` keep meaning the 30 free ones.

- [ ] **Step 1: Write the failing rules tests** in `family.test.ts`. Seed `mapSteps` with the file's admin `seed` helper.

```ts
it('nobody but the server writes mapSteps', async () => {
  // kid k1 has mapSteps: 3
  for (const db of [parentCtx(env, 'p1').firestore(), kidCtx(env, 'fam1', 'k1').firestore()]) {
    await assertFails(updateDoc(doc(db, 'families/fam1/kids/k1'), { mapSteps: 99 }));
    await assertFails(updateDoc(doc(db, 'families/fam1/kids/k1'), { avatar: 'fox', mapSteps: 99 }));
  }
});
it('a new kid starts with no steps', async () => {
  // base = the valid kid the file's create tests use
  await assertFails(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, mapSteps: 60 }));
  await assertFails(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, avatar: 'robot' }));
  await assertSucceeds(setDoc(doc(pdb, 'families/fam1/kids/kNew'), { ...base, mapSteps: 0 }));
});
it('a special avatar needs its steps', async () => {
  // mapSteps 4: robot fails. mapSteps 5: robot succeeds, peacock fails.
  // mapSteps 60: crown succeeds. No mapSteps field: robot fails, trex succeeds.
});
it('a parent can still edit a kid who wears an earned avatar', async () => {
  // { mapSteps: 5, avatar: 'robot' }: parent sets deductionsEnabled: true, succeeds
});
```

- [ ] **Step 2: Write the failing app tests** in `avatars.test.ts`:

```ts
it('special avatars are new, and unlock every 5 steps', () => {
  expect(SPECIAL_AVATAR_IDS.length).toBeGreaterThanOrEqual(10);
  expect(SPECIAL_AVATAR_IDS.some((id) => isAvatar(id))).toBe(false);
  const free = Object.values(AVATARS) as string[];
  expect(Object.values(SPECIAL_AVATARS).some((e) => free.includes(e))).toBe(false);
  expect(stepsFor('robot')).toBe(5);
  expect(stepsFor('crown')).toBe(60);
  expect(milestoneAvatar(1)).toBe('robot');
  expect(milestoneAvatar(13)).toBeNull();
  expect(avatarEmoji('robot')).toBe('🤖');
});
it('the rules hold the same special avatars and steps, exactly', () => {
  const map = rules.match(/specialAvatarSteps\(\) \{\s*return \{([^}]+)\}/);
  const inRules = Object.fromEntries([...map![1]!.matchAll(/'([a-z]+)': (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  expect(inRules).toEqual(Object.fromEntries(SPECIAL_AVATAR_IDS.map((id) => [id, stepsFor(id)])));
});
it('every avatar has a name in both languages', () => { /* avatar.names.<id> in es.json and en.json, for all 42 ids */ });
```

- [ ] **Step 3: Run both** (`npm run test:rules`, `npm run test:app`). Expected: the new tests FAIL.
- [ ] **Step 4: Change the rules.** Add the function, and one more `||` branch at the end of `avatarOk()`:

```
// steps each special avatar needs (app/src/lib/avatars.ts, kept in step by avatars.test.ts)
function specialAvatarSteps() {
  return {'robot': 5, 'peacock': 10, 'whale': 15, 'alien': 20, 'flamingo': 25, 'genie': 30,
          'eagle': 35, 'hedgehog': 40, 'ghost': 45, 'parrot': 50, 'elf': 55, 'crown': 60};
}
// in avatarOk(); on create `resource` is null, so this branch denies, as intended
|| (request.resource.data.avatar in specialAvatarSteps()
    && resource.data.get('mapSteps', 0) >= specialAvatarSteps()[request.resource.data.avatar])
```

  Create also needs `request.resource.data.get('mapSteps', 0) == 0`. The parent update's forbidden keys become `['spendableBalance', 'savingsBalance', 'mapSteps']`.
- [ ] **Step 5: Implement the `avatars.ts` exports** and add the 12 `avatar.names`:

| id | es | en |
|---|---|---|
| robot / peacock / whale | Robot / Pavo real / Ballena | Robot / Peacock / Whale |
| alien / flamingo / genie | Extraterrestre / Flamenco / Genio | Alien / Flamingo / Genie |
| eagle / hedgehog / ghost | Águila / Erizo / Fantasma | Eagle / Hedgehog / Ghost |
| parrot / elf / crown | Loro / Elfo / Corona | Parrot / Elf / Crown |

- [ ] **Step 6: Run both suites.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(rules): mapSteps is server-only; special avatars need their steps`

### Task 3: Backfill script, then ship PR 1

**Files:**
- Create: `scripts/backfill-map-steps.mjs`
- Test: `functions/src/backfillMapSteps.test.ts` (functions already has the admin SDK and the emulator)
- Modify: `README.md` (a short "Backfill map steps" section next to the voice section)

**Interfaces:**
- Produces: `export async function backfillMapSteps(db, { apply, log = console.log }): Promise<{ kids: number; changed: number }>`. CLI: `node scripts/backfill-map-steps.mjs --project <id> [--apply]`.

- [ ] **Step 1: Write the failing tests**

```ts
// seed: fam1/k1 with 3 approved, 1 sent, 1 returned; fam1/k2 with 0; fam2/k1 with 1 approved
it('sets each kid to their own approved count', …)   // 3, 0, 1; returns { kids: 3, changed: 3 }
it('a dry run writes nothing', …)                    // apply: false: mapSteps undefined for all; changed: 3
it('running again changes nothing', …)               // second apply returns { kids: 3, changed: 0 }
it('corrects a wrong number instead of adding', …)   // k1 had mapSteps: 1, becomes 3
it('an approval landing at the same time is not lost', async () => {
  await Promise.all([
    backfillMapSteps(db, { apply: true, log: () => {} }),
    approveInvoiceCore(db, parentAuth, { familyId: 'fam1', invoiceId: 'sent1' }),
  ]);
  expect((await db.doc('families/fam1/kids/k1').get()).get('mapSteps')).toBe(4);
});
```

- [ ] **Step 2: Run.** `npm run test:functions`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** For every kid of every family, one `db.runTransaction`: `tx.get(kidRef)`, then `tx.get(invoices.where('kidId','==',id).where('status','==','approved').count())`, then `tx.update(kidRef, { mapSteps: count })` only when it differs and `apply` is true. Reading the kid first locks it, which is what makes the last test pass. Log counts and ids only, never names. Import `firebase-admin` inside `main()` only. Without `--project`, print the usage and exit 1. Without `--apply`, print "dry run".
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(scripts): backfill map steps from approved invoices`
- [ ] **Step 6: Open PR 1** (Tasks 1–3). Merge only with the user's OK, then wait for Deploy to succeed.
- [ ] **Step 7: Run the backfill in production, with the user's OK.** First the dry run, and show its output: `node scripts/backfill-map-steps.mjs --project opsix-kids-money`. Then the same with `--apply`. Then the dry run again. Expected: `changed: 0`.

---

## PR 2: the map

### Task 4: The trail as data

**Files:**
- Create: `app/src/map/trail.ts`
- Test: `app/src/map/trail.test.ts`

**Interfaces:**
- Consumes: `STEPS_PER_MILESTONE` from `lib/avatars.js`; `Pillar` from `lib/catalog.js`.
- Produces:
  - `interface TrailInvoice { id: string; status: string; category?: Pillar | null; approvedAt?: Timestamp | null; createdAt?: Timestamp | null }`
  - `interface Stop { n: number; kind: 'done' | 'waiting' | 'next'; milestone: boolean; pillar: Pillar | null }`
  - `buildTrail(steps: number, invoices: TrailInvoice[]): Stop[]`, ascending from stop 1
  - `stepsToMilestone(steps: number): number` (1 to 5)
  - `milestonesBetween(from: number, to: number): number[]`
  - `stopPosition(n: number, total: number): { x: number; y: number }` in a 320-wide viewBox, 88 per stop, stop 1 at the bottom

- [ ] **Step 1: Write the failing tests**

```ts
it('a new kid: nothing done, two chests ahead', () => {
  const s = buildTrail(0, []);
  expect(s.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(s.every((x) => x.kind === 'next')).toBe(true);
  expect(s.filter((x) => x.milestone).map((x) => x.n)).toEqual([5, 10]);
});
it('the trail always ends 5 stops past the next chest', () => {
  expect(buildTrail(4, []).length).toBe(10);
  expect(buildTrail(5, []).length).toBe(15);
});
it('done stops take the pillar of the activity, oldest approval first', …) // approvedAt, else createdAt; input shuffled
it('only a sent invoice makes the next stop wait', …)   // sent: stop steps+1 'waiting'; countered, returned, draft: 'next'
it('two sent invoices still light one stop', …)
it('more steps than known invoices: the rest have no pillar', …) // steps 3, 1 approved: pillars [learn, null, null]
it('fewer steps than approved invoices: follows steps', …)       // steps 1, 3 approved: one 'done'
it('counts down to the chest', () => { expect([0, 3, 4, 5].map(stepsToMilestone)).toEqual([5, 2, 1, 5]); });
it('finds the chests passed', () => {
  expect(milestonesBetween(4, 5)).toEqual([1]);
  expect(milestonesBetween(3, 11)).toEqual([1, 2]);
  expect(milestonesBetween(5, 6)).toEqual([]);
});
it('goes up the screen and stays inside it', …) // y falls as n grows; 40 <= x <= 280 for n = 1..60
```

- [ ] **Step 2: Run.** `cd app && npx vitest run src/map/trail.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as pure functions with no React. `x = 160 + 100 * sin(n * π / 3)`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): trail model for the adventure map`

### Task 5: What to animate and celebrate

**Files:**
- Create: `app/src/map/useMapJourney.ts`
- Test: `app/src/map/useMapJourney.test.ts` (`renderHook`, fake timers, the `memoryStorage` stub from `KidHome.test.tsx`)

**Interfaces:**
- Consumes: `milestonesBetween`.
- Produces:
  - `HOP_MS = 600`, `MAX_HOPS = 5`
  - `interface Party { kind: 'first' | 'unlock'; milestones: number[] }`
  - `useMapJourney(a: { familyId: string; kidId: string; steps: number; reducedMotion: boolean }): { at: number; hopping: boolean; party: Party | null; dismiss(): void }`, where `at` is the steps to draw now
  - Device key `mk.map.{familyId}.{kidId}` holding `{"shown": number}`

- [ ] **Step 1: Write the failing tests**

```ts
it('first opening with 12 steps: at 12, a first party with chests 1 and 2', …)
it('first opening with 3 steps: a first party with no chests', …)
it('first opening with 0 steps: no party; stores shown 0', …)
it('the first party comes back until dismissed, then never again', …) // remount before and after dismiss()
it('one new step: hops from 6 to 7 in HOP_MS, no party, stores 7', …)
it('passing a chest: arrives at 5, then an unlock party with [1]; stored only on dismiss', …)
it('10 approvals since last time: starts 5 behind, reveals both chests', …) // shown 2, steps 12: at 7, then 12; milestones [1, 2]
it('a step arriving while the map is open hops too', …)
it('reduced motion: straight to the end, party still shown', …)
it('storage that throws, or holds junk: current position, no party, no crash', …)
it('steps lower than stored (stale cache): shows steps, stores nothing', …)
it("another kid on the same phone has their own state", …) // rerender with k2: k1's value is untouched
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Read storage once per key. "None stored" is a first opening; "threw or not a number" is a silent current position. Start hopping at `max(shown, steps - MAX_HOPS)`. `unlock.milestones` comes from the stored value, not from where the hop started. Clear the timer on unmount.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): map journey — hops, unlocks and the first-opening party`

### Task 6: Earned avatars in the picker, with a gold ring

**Files:**
- Modify: `app/src/components/AvatarPicker.tsx` and `.module.css`, `app/src/screens/kid/KidAvatar.tsx`, `app/src/kid/KidSessionContext.tsx` (`Kid.mapSteps?: number`), `app/src/styles/global.css`, `app/src/kid/KidShell.tsx`, `app/src/screens/kid/KidHome.tsx`, `app/src/screens/kid/KidProfiles.tsx`, both i18n files
- Test: create `app/src/components/AvatarPicker.test.tsx`; extend `KidHome.test.tsx`

**Interfaces:**
- Produces: `AvatarPicker({ value, steps, onPick, disabled })` with `steps: number` and `onPick: (id: AnyAvatarId) => void`; a global class `avatar-earned` (3px ring in `--c-coin`).

- [ ] **Step 1: Write the failing tests**

```ts
it('shows the 30 free ones, then 12 special ones', …)
it('at 5 steps Robot can be picked; Pavo real is locked and says 5 more', …)
  // button 'Robot' enabled and calls onPick('robot')
  // button 'Pavo real, bloqueado: faltan 5 pasos' is disabled and shows 🔒
it('one step short says 1 paso', …)            // steps 4: 'Robot, bloqueado: falta 1 paso'
it('with no steps every free avatar still works', …)
// KidHome: avatar 'robot' has class avatar-earned; avatar 'trex' does not
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `KidAvatar` passes `kid.mapSteps ?? 0`. Add `avatar-earned` where the header, Home and the profile list draw a special avatar. No parent screen gets it. Copy:

| key | es | en |
|---|---|---|
| `avatar.special` (heading) | Amigos del mapa | Map friends |
| `avatar.locked_one` | {{name}}, bloqueado: falta {{count}} paso | {{name}}, locked: {{count}} more step |
| `avatar.locked_other` | {{name}}, bloqueado: faltan {{count}} pasos | {{name}}, locked: {{count}} more steps |

- [ ] **Step 4: Run** the app suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): special avatars in the picker, with a gold ring`

### Task 7: The map screen

**Files:**
- Create: `app/src/map/Trail.tsx`, `app/src/map/MapParty.tsx`, `app/src/map/map.module.css`, `app/src/screens/kid/KidMap.tsx`
- Modify: `app/src/kid/kidRoutes.tsx`, `app/src/voice/lines.json`, `app/public/voice/**` (generated), both i18n files
- Test: create `app/src/screens/kid/KidMap.test.tsx` (the emulator setup of `KidHome.test.tsx`); extend `KidShell.test.tsx`

**Interfaces:**
- Consumes: everything from Tasks 4–6.
- Produces: `<Trail stops at avatar teen />`, `<MapParty party teen onWear(id) onClose />`, `<KidMap />` at `/kid/map`.

- [ ] **Step 1: Write the failing tests.** Stops are `<li data-kind data-pillar data-milestone>`.

```ts
// KidShell: tabs in order are Inicio, Mapa, Nueva factura, Mis facturas
it('7 steps: 7 done stops, the avatar on stop 8, "Faltan 3 pasos para el cofre"', …)
it('a sent invoice makes stop 8 wait; a countered one does not', …)
it('a kid doc without mapSteps shows a fresh trail', …)
it('no avatar chosen: shows ✨', …)
it('first opening with 12 steps: the party offers Robot and Pavo real', …)
it('"Ponérmelo" saves the avatar and closes at once, before the server answers', …) // updateDoc never settles
it('if saving the avatar fails, the map says so', …)
it('a chest past the last avatar celebrates without one', …)   // shown 64, steps 65
it('5-8: the pig says map_chest_near by itself when 2 or fewer are left', …)
it('8-12: silent until the pig is tapped', …)
it('12-16: "Nivel 2" at stop 5, no 🎁, no pig, nothing spoken', …)
it('reduced motion: no hop', …)
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Add the route and tab** `{ to: '/kid/map', labelKey: 'kidNav.map', icon: '🗺️' }`, second in `KID_TABS`.
- [ ] **Step 4: Build the screen.** `KidMap` queries `invoices where kidId == me`, the same query as Home, so no new index. `Trail` is one SVG path behind positioned `<li>`s, and scrolls the avatar to the centre on mount (`scrollIntoView?.()`, which jsdom lacks). Done stops use the pillar colours and text colour of `.pillar_*` in `NewInvoice.module.css`; no pillar uses `--c-line`. Waiting is a pink glow with ⏳. `MapParty` is a `role="dialog"`. `onWear` starts `updateDoc` without awaiting it, closes, and shows `ErrorBanner` if it rejects. The pig and its narration live in a child rendered only when `ageMode !== '12-16'`, using `useNarration(clip, { auto: ageMode === '5-8' })`. The clip is `map_first` or `map_unlock` during a party, `map_chest_near` at 2 or fewer left, otherwise `map_hop`.

| key | es | en |
|---|---|---|
| `kidNav.map` | Mapa | Map |
| `map.title` | Mi camino | My trail |
| `map.left_one` / `_other` | Falta {{count}} paso para el cofre / Faltan {{count}} pasos para el cofre | {{count}} step to the chest / {{count}} steps to the chest |
| `map.leftLevel_one` / `_other` | Falta {{count}} paso para el nivel {{level}} / Faltan {{count}} pasos para el nivel {{level}} | {{count}} step to level {{level}} / {{count}} steps to level {{level}} |
| `map.level` | Nivel {{level}} | Level {{level}} |
| `map.waiting` | Esperando a un adulto | Waiting for a grown-up |
| `map.first` | ¡Mira todo lo que ya ganaste! | Look at everything you already earned! |
| `map.welcome` | ¡Este es tu camino! Cada actividad aprobada es un paso. | This is your trail! Every approved activity is a step. |
| `map.unlocked` | ¡Tienes un nuevo amigo! | You have a new friend! |
| `map.chest` | ¡Abriste otro cofre! | You opened another chest! |
| `map.chestLevel` | ¡Subiste de nivel! | You leveled up! |
| `map.wear` | Ponérmelo | Wear it |
| `map.close` | Seguir | Keep going |

- [ ] **Step 5: Add the pig's 4 lines** to `lines.json`, then run `npm run voice -- --placeholder --only map_hop map_chest_near map_unlock map_first`.

| id | es | en |
|---|---|---|
| `map_hop` | ¡Vas muy bien! Sigue por el camino. | You are doing great! Keep going on the trail. |
| `map_chest_near` | ¡Ya casi llegas al cofre! | You are almost at the chest! |
| `map_unlock` | ¡Tienes un nuevo amigo! | You have a new friend! |
| `map_first` | ¡Mira todo lo que ya ganaste! | Look at everything you already earned! |

- [ ] **Step 6: Run** `npm run test:app` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(app): 🗺️ the adventure map`

### Task 8: End to end, then ship PR 2

**Files:**
- Create: `e2e/map.spec.ts` (the `wipe` and sign-up steps of `e2e/helper.spec.ts`)

- [ ] **Step 1: Write the test.** A kid opens the map at stop 1, then sends an invoice and sees the waiting stop. The parent approves it. The kid opens the map again: one done stop, "Faltan 4 pasos para el cofre".
- [ ] **Step 2: Run** `npm run test:e2e`. Expected: PASS, along with the older specs.
- [ ] **Step 3: Look at it.** Screenshots at 390×844 for 5–8, 8–12 and 12–16, each with 0, 7 and 40 steps, plus the first-opening party. Show them to the user before merging.
- [ ] **Step 4: Commit, open PR 2**, and merge only with the user's OK.

## Needs a person

- **The pig's real voice.** Every clip in the app today (all 278) is a placeholder beep, so the 4 new lines will beep too. Someone with the ElevenLabs key runs `npm run voice` once and commits the result, which fixes every line in the app. The map works without it.
- **OK to merge each PR, and to run the backfill in production.**
