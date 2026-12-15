# Choose Your Path Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the map, the trail splits into up to three activities a kid can start right there, always including one from Aprender.

**Architecture:** A pure function picks the paths from the activities and the kid's invoices the phone already has. The trail keeps a gap in front of the avatar's stop, and a new component draws the paths in it. `?from=map` in the URL remembers where the kid started, so sending brings them back.

**Tech Stack:** React 18 + Vite, react-router v6, react-i18next, Firestore, Vitest + Testing Library, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-map-choices-design.md`

## Global Constraints

- App only: no change to functions, rules, indexes, steps or money.
- At most three paths. At least one is pillar `learn` whenever the family has one left to offer; an unfinished learning activity counts.
- The three do not shuffle: they change only when the kid's invoices or the family's activities change.
- Inicio looks and behaves exactly as today.
- Works from the Firestore cache. Spanish and English. Reduced motion respected.
- 5–8: first tap reads, second chooses (`ReadFirstZone` does this; every path needs `data-speak`). 12–16: plain style, no pig.
- Nothing on the fork shows during hops or parties.
- Local test runs on Node 25+ need `NODE_OPTIONS=--no-experimental-webstorage`.

## Review Focus

1. **"Sent!" cut off:** at 5–8 the map's pig would speak over the `sent` clip on the way back. It stays quiet on that return. Test in Task 3.
2. **Unfinished invoice with no activity to show** (free-form, or the activity was retired): it still appears, named by its own description. Tests in Tasks 1 and 3.
3. **The same activity twice** (an open draft, and again as a new idea): it appears only once. Test in Task 1.
4. **An invoice just created on this phone has no `createdAt` yet:** it counts as the newest, so the activity just done is not offered first. Test in Task 1.
5. **Long titles on a small phone (320 px):** the three paths do not overlap or leave the screen. Test in Task 4.

---

### Task 1: Which paths to offer

**Files:**
- Create: `app/src/lib/offered.ts`, `app/src/map/paths.ts`
- Modify: `app/src/screens/kid/KidHome.tsx` (use `offeredActivities`; delete its own filter and sort, and its local `Activity` type)
- Test: `app/src/lib/offered.test.ts`, `app/src/map/paths.test.ts`

**Interfaces:**
- Produces, from `lib/offered.ts`:
  - `interface OfferedActivity { id: string; titleEs: string; titleEn: string; descriptionEs: string; descriptionEn: string; suggestedPrice: number; category: Pillar; repeatable: boolean; icon?: string | null }`
  - `offeredActivities<A extends OfferedActivity>(activities: A[], invoices: { status: string; activityId?: string | null }[]): A[]`: Inicio's rule today. Drops one-time activities already approved; sorts by pillar order, then price.
- Produces, from `map/paths.ts`:
  - `interface PathInvoice { id: string; status: string; activityId?: string | null; category?: Pillar | null; description: string; createdAt?: { toMillis(): number } | null }`
  - `type Path = { kind: 'activity'; activity: OfferedActivity } | { kind: 'unfinished'; invoice: PathInvoice; activity: OfferedActivity | null; pillar: Pillar | null }`
  - `choosePaths(activities: OfferedActivity[], invoices: PathInvoice[]): Path[]`
  - `MAX_PATHS = 3`

- [ ] **Step 1: Write the failing tests.** In `paths.test.ts`, with helpers `act(id, category, price?, repeatable?)` and `inv(id, status, activityId, ms, extra?)`, comparing ids (`u:<invoiceId>` for an unfinished one):

```ts
const all = [act('read', 'learn', 5), act('teach', 'learn', 4), act('brave', 'courage', 8), act('idea', 'ideas', 7), act('cook', 'help', 3)];
it('a new kid: one from Aprender first, then other pillars', () => {
  expect(ids(choosePaths(all, []))).toEqual(['teach', 'brave', 'idea']);
});
it('always one from Aprender, even when those were all done most recently', () => {
  const r = choosePaths(all, [inv('1', 'approved', 'read', 90), inv('2', 'approved', 'teach', 80)]);
  expect(ids(r)).toEqual(['teach', 'brave', 'idea']);   // teach: longer ago than read
});
it('the others are the ones gone longest without doing', () => {
  const r = choosePaths(all, [inv('1', 'approved', 'brave', 90)]);
  expect(ids(r)).toEqual(['teach', 'idea', 'cook']);
});
it('the same input gives the same paths, in any input order', …)       // reversed arrays, equal result
it('unfinished goes first, and one from Aprender is still there', …)   // draft of cook: ['u:d', 'teach', 'brave']
it('an unfinished learning activity counts as the Aprender one', …)    // returned read: ['u:r', 'brave', 'idea']
it('only the newest unfinished one takes a place', …)                  // draft at 10, countered at 20: only 'u:<countered>'
it.each(['sent', 'approved'])('%s is not unfinished', …)
it('an activity with an open draft is not offered again beside it', …) // draft of teach: 'teach' absent, 'u:d' present
it('an unfinished one whose activity is gone keeps its place', …)      // activity: null, pillar from invoice.category
it('an invoice without createdAt yet is the newest', …)                // sent teach, createdAt null: 'read' is the Aprender one
it('no Aprender left: other pillars fill all three', …)
it('fewer than three pillars: fills from the same pillar', …)          // two learn, nothing else: both
it('one activity gives one path, none gives none', …)
```

  In `offered.test.ts`: a one-time activity approved is dropped; one only `sent` stays; order is pillar, then price.
- [ ] **Step 2: Run.** `cd app && npx vitest run src/lib/offered.test.ts src/map/paths.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** `choosePaths` in this order:
  1. The newest of `draft` / `returned` / `countered`, if any, takes the first place.
  2. Rank `offeredActivities(...)`, minus that invoice's activity, by when the kid last made an invoice for it (never = first, no `createdAt` = last). Ties keep the offered order.
  3. If nothing chosen so far is `learn`, take the first `learn`.
  4. Fill up to `MAX_PATHS` with the first of each pillar not used yet, then with whatever is left.
- [ ] **Step 4: Run** the same tests, then `npm run test:app`. Expected: PASS, with `KidHome.test.tsx` unchanged.
- [ ] **Step 5: Commit** `feat(app): choose up to three paths, always one from Aprender`

### Task 2: Back to the map after sending

**Files:**
- Create: `app/src/map/fromMap.ts`
- Modify: `app/src/screens/kid/NewInvoice.tsx`, `app/src/screens/kid/InvoiceNegotiation.tsx`
- Test: `app/src/screens/kid/NewInvoice.test.tsx`, `app/src/screens/kid/InvoiceNegotiation.test.tsx`

**Interfaces:**
- Produces, from `map/fromMap.ts`:
  - `withFromMap(path: string): string` (adds `from=map`, with `?` or `&`)
  - `useFromMap(): boolean` (reads the current URL)
  - `JUST_SENT = { justSent: true } as const`, the navigation state used when returning to the map after a send

- [ ] **Step 1: Write the failing tests**

```ts
// NewInvoice, at /kid/new?activity=act1&from=map
it('started from the map: sending goes back to the map', …)              // location /kid/map, state { justSent: true }
it('5-8, from the map: a pillar activity keeps the way back', …)         // /kid/new?from=map: each tile href has from=map
// InvoiceNegotiation, at /kid/invoice/inv1?from=map
it('opened from the map: the back link goes to the map', …)              // link 'Mapa' -> /kid/map
it.each(['draft', 'returned'])('opened from the map: sending a %s goes back to the map', …)
it('opened from the map: deleting a draft goes back to the map', …)      // /kid/map, with no justSent
```

  The existing tests without `from=map` (send and delete land on `/kid/invoices`; a resend stays on the page) stay unchanged.
- [ ] **Step 2: Run.** `npm run test:app`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Accepting a counter-offer stays on the page, because its celebration plays there.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): what starts on the map ends on the map`

### Task 3: The fork on the trail

**Files:**
- Create: `app/src/map/MapPaths.tsx`
- Modify: `app/src/map/trail.ts`, `app/src/map/TrailView.tsx`, `app/src/map/map.module.css`, `app/src/screens/kid/KidMap.tsx`, `app/src/voice/lines.json`, `app/public/voice/**` (generated), both i18n files
- Test: `app/src/map/trail.test.ts`, `app/src/screens/kid/KidMap.test.tsx`

**Interfaces:**
- Consumes: `choosePaths`, `Path`, `withFromMap`, `JUST_SENT`; `spokenActivity` from `components/ActivityOption.js`; `invoiceTitle` from `lib/kidInvoiceView.js`.
- Produces:
  - `FORK_HEIGHT = 280`; `stopPosition(n, total, forkAfter?)` and `trailHeight(total, forkAfter?)`, where stops up to `forkAfter` move down by `FORK_HEIGHT`
  - `TrailView` takes `forkAfter: number` and `children` (drawn in the gap)
  - `<MapPaths paths onMore />`, where `onMore(): void`

- [ ] **Step 1: Write the failing tests**

```ts
// trail.test.ts
it('leaves room for the fork above stop forkAfter only', () => {
  expect(stopPosition(3, 10, 3).y - stopPosition(4, 10, 3).y).toBe(88 + 280);
  expect(stopPosition(4, 10, 3).y - stopPosition(5, 10, 3).y).toBe(88);
  expect(trailHeight(10, 3)).toBe(1160);
});
// KidMap.test.tsx; openMap gains `activities`. Paths are links in the list 'Elige tu camino'
it('offers three activities, one from Aprender, each leading to its own screen', …)
  // href /kid/new?activity=<id>&from=map, with title and price; data-speak is spokenActivity(title, description)
it('a returned invoice comes first, marked ✏️, and opens that invoice', …)
  // link 'Termina: Lee un libro' -> /kid/invoice/i0?from=map
it('an unfinished free-form invoice is named by its description', …)
it('while one waits for a parent, the paths are still there', …)
it('no paths during hops or a party; they appear after', …)
it('no activities: one path, 📷 Hice otra cosa, to /kid/new?from=map', …)
it('nothing is offered until activities and invoices have loaded', …)     // never flashes the 📷-only fork
it('5-8: the pig asks which path', …)                                     // plays map_choose
it('5-8: 2 or fewer steps from a chest, the pig says that instead', …)    // map_chest_near
it('5-8: back from sending, the pig lets "sent" finish', …)               // route state JUST_SENT: nothing played
it('12-16: the same paths, no pig', …)
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `forkAfter` is always `steps + 1`, so the gap is already there during hops and nothing jumps when the paths appear. The solid trail skips the gap; dotted branches in `--c-accent` go from the avatar's stop through each path to the next stop. Paths sit at 17 / 50 / 83 % across for three, 30 / 70 % for two, 50 % for one.
  - Each path: an 80 px picture ringed in its pillar colour (`--c-line` when unknown), the title on at most two lines, then the price. An unfinished one shows `map.unfinished.<status>` in place of the price.
  - Opening scroll uses `block: 'end'` with a `scroll-margin-bottom` on the avatar, so the avatar stands low and the fork is in view.
  - `MapPig`: party line first, then `map_chest_near`, then `map_choose` when there are paths, else `map_hop`. With `justSent`, only a party line plays by itself.

| key | es | en |
|---|---|---|
| `map.choose` | Elige tu camino | Choose your path |
| `map.finish` | Termina: {{title}} | Finish: {{title}} |
| `map.unfinished.draft` | Falta enviarla | Not sent yet |
| `map.unfinished.returned` | Te la devolvieron | Sent back to you |
| `map.unfinished.countered` | Te ofrecen otro precio | A new price for you |
| `map.other` | Hice otra cosa | I did something else |
| `map.more` | Ver más | See more |

  Voice line `map_choose`: "¿Qué camino quieres tomar?" / "Which path do you want to take?". Generate it with `npm run voice -- --placeholder --only map_choose`.
- [ ] **Step 4: Run** `npm run test:app` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): the trail splits into activities to choose`

### Task 4: "Ver más", end to end, and ship

**Files:**
- Create: `app/src/map/MoreActivities.tsx`
- Modify: `app/src/screens/kid/KidMap.tsx`, `app/src/map/map.module.css`, `e2e/map.spec.ts`
- Test: `app/src/screens/kid/KidMap.test.tsx`

**Interfaces:**
- Produces: `<MoreActivities activities={OfferedActivity[]} onClose />`, a `role="dialog"` named `map.more`, with an `ActivityOption` per activity and a 📷 link.

- [ ] **Step 1: Write the failing tests**

```ts
it('Ver más lists every activity Inicio offers, and 📷 Hice otra cosa', …) // hrefs all carry from=map
it('Ver más closes with its button and with Escape, back to the map', …)
it('a one-time activity already approved is not in Ver más', …)
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse the overlay of `MapParty`. The close button stays in sight while the list scrolls.
- [ ] **Step 4: Extend `e2e/map.spec.ts`.** The parent creates three activities (one Aprender) with 60-character titles. At 320×568 the three paths do not overlap each other and stay inside the screen. Then the kid taps the Aprender path, adds a photo, sends, lands on `/kid/map` and sees the ⏳.
- [ ] **Step 5: Run everything:** `npm run test:app`, `npm run test:e2e`, `npm run typecheck`, `npm run build:app`. Expected: PASS.
- [ ] **Step 6: Screenshots** at 390×844 for 5–8, 8–12 and 12–16: three paths, with an unfinished one, with none, and Ver más. Show them to the user.
- [ ] **Step 7: Commit** `feat(app): see every activity from the map`, open the PR, and merge only with the user's OK. No backfill or server step is needed.

## Needs a person

- The pig's new line is a placeholder beep until someone records the real voice with the ElevenLabs key.
