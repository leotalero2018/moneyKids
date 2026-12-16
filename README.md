# Money Kids

A family money app: kids submit invoices for work they've done, parents approve
or counter-offer, and balances move. All amounts are integer minor units — never
floats, never a hardcoded `/100`.

## Workspaces

| Path | What it is |
|---|---|
| `app/` | React + Vite PWA (parent and kid experiences) |
| `functions/` | Cloud Functions — the only path that can move money |
| `packages/shared/` | Money helpers and validation shared by both |
| `packages/rules-tests/` | Firestore and Storage security-rules tests |
| `e2e/` | Playwright, mobile viewport, against the emulators |

## Local development

```bash
npm ci
npm run emulators      # firestore, auth, functions, storage
npm run dev            # the app, against those emulators
```

Tests:

```bash
npm run typecheck      # all workspaces
npm test               # unit tests
npm run test:rules     # security rules
npm run test:functions # callables, against the emulators
npm run test:app       # component tests
npm run test:e2e       # Playwright
```

Every emulator-backed script builds the functions bundle first, so the staged
artifact is never stale.

## Environment variables

Only the app has them; `functions/` reads no configuration and holds no
secrets. Everything the callables need comes from the Firebase Admin SDK's
ambient credentials.

**Every `VITE_`-prefixed variable is inlined into the browser bundle.** Anyone
can read them with devtools. That is fine — the Firebase web config is public
by design, and access is controlled by the Firestore and Storage rules and by
the callables, not by keeping these values hidden. Never put an API secret or a
service-account key in one.

| File | Committed? | Loaded in | Purpose |
|---|---|---|---|
| `app/.env` | yes | every mode | Emulator defaults. Used by `npm run dev` and every test run. |
| `app/.env.local` | **no** | every mode | Yours. Overrides `.env`. |
| `app/.env.production` | yes | production builds | Blanks `VITE_USE_EMULATORS` so a deployed bundle never tries to reach `127.0.0.1` from someone's phone. |
| `app/.env.production.local` | **no** | production builds | Written by CI at build time from repo secrets. |
| `app/.env.example` | yes | never | Template and explanation. Inert — Vite does not load it. |

**Later files win.** That ordering is easy to get backwards, so it is worth
stating plainly: `.env.production` **overrides** `.env.local`. With
`VITE_FB_PROJECT_ID` set in both, a production build takes the value from
`.env.production`.

The practical consequence: `.env.local` is the right file for pointing
`npm run dev` and the tests somewhere else, and the *wrong* file for pointing a
production build somewhere else — any key `.env.production` also sets will
silently win. Use `.env.production.local` for that, which is what CI does.

Anything matching `*.local` is gitignored, which is Vite's convention for
per-developer files.

Normal development needs no setup: `npm run emulators` then `npm run dev` picks
up the committed `app/.env`. To point the dev server at a real project:

```bash
cp app/.env.example app/.env.local
firebase apps:sdkconfig web --project <project-id>   # fill in the values
# then set VITE_USE_EMULATORS= (empty) in .env.local
```

That reads and writes real family data, so prefer the emulators.

A subtlety worth knowing: Vitest runs in Vite's `test` mode, not `development`,
so a `.env.development` file would not be loaded by the test suite. That is why
the shared defaults live in plain `.env`.

## Deploying

**Production deploys run from CI.** `.github/workflows/deploy.yml` fires on merge
to `main` and is the only path that should reach the live project. It passes
`--project` explicitly from `secrets.FIREBASE_PROJECT_ID`, and `--only` so the
deploy surface is always named.

`.firebaserc` deliberately defines **no production alias**. `default` is the dev
project, and the live project is named by its bare id when you need it — every
place that accepts an alias accepts a project id:

```bash
firebase firestore:databases:list --project opsix-kids-money   # read-only, fine
```

An alias would buy nothing but risk: it would put `firebase deploy -P prod` —
rules, indexes and the nine money callables, against real family data — one flag
away for anyone with credentials. Don't run `firebase use` with the production
project either; it makes the target sticky for every later command in that
checkout.

### How the functions bundle is built

Cloud Build runs `npm install` inside `functions.source`, isolated from the npm
workspace, so it cannot resolve the local unpublished `@money-kids/shared`.
`functions/scripts/stage.mjs` therefore generates the artifact Cloud Build
installs: it bundles `src/index.ts` (inlining `shared`) into `functions/deploy/`
alongside a manifest listing only the published runtime externals.

- `functions/scripts/deploy-contract.mjs` is the single place to edit the list of
  callables and the runtime externals.
- `functions/deploy.lock.json` is **committed** and pins the 241-package
  transitive tree the deployed functions run on. Refresh it deliberately:
  ```bash
  npm run stage:lock -w @money-kids/functions
  ```
  `.github/workflows/refresh-deploy-lock.yml` does this weekly and opens a PR
  when the tree moves.
- `functions/deploy/.gitkeep` is committed so the staged directory exists in a
  fresh clone. Deploying after deleting `functions/deploy` does work today —
  firebase-tools runs `predeploy` before validating `functions.source` — but
  that ordering is undocumented, so the tracked empty directory is a hedge
  against it changing.

**Source maps ship to production.** The bundle is deployed with its `.map` and
`process.setSourceMapsEnabled(true)`, so a stack trace from a money callable
points at real source rather than generated code. The tradeoffs are deliberate:
the deployed artifact contains first-party source including the money helpers,
and enabling source maps costs a little cold start on every instance. An
unreadable stack trace from a ledger write costs more.

**The functions run on Node 22.** Google decommissioned the Node 20 runtime on
2026-10-30 and refuses deploys that name it, so `engines.node` in
`functions/package.json`, the bundle target in `stage.mjs` and every workflow's
`node-version` move together.

**`firebase-admin` is held at 13.** Version 14 pulls a CommonJS `jwks-rsa` that
requires an ESM-only `jose`, which only Node 22.12+ can `require()`. The runtime
is now there (#15), so 14 can load; bumping it is a separate, deliberately
tested change. Until then, holding it in `dependabot.yml` also
suppresses security *update PRs* for that package — Dependabot alerts still
appear in the Security tab, but no fix is proposed automatically, so acting on
one is manual. The weekly `refresh-deploy-lock` audit reports the same findings
against the deployed tree.

**Known gap.** The emulator loads the staged bundle but resolves
`firebase-admin` by hoisting to the root `node_modules`, while production
installs the pinned staged tree. `npm run build` reports where the two
disagree, loudly for packages on the ledger path. Tracked in #6.

The build enforces its own invariants (first-party-only inputs, a self-contained
bundle, `shared` surviving tree-shaking, the callable export surface, and
lockfile consistency) and fails rather than deploying something subtly wrong.
`npm run build:deploy` is the strict variant used by the predeploy hook and CI.

## Voice helper

Going live with the "🐷 Ayúdame" voice helper needs a few steps outside CI (secret, IAM, spend limit, legal review, device check): see [`docs/voice-helper-production.md`](docs/voice-helper-production.md).

## AI activity ideas

The "✨ Más ideas" screen lets a kid find new activities with AI and ask a parent for them. Going live needs a few steps outside CI (spend limit, legal review of the consent text, device check): see [`docs/ai-ideas-production.md`](docs/ai-ideas-production.md).

## Parent notifications

Parents get a push notification when a kid sends an invoice. It needs three public keys (`VITE_FB_APP_ID`, `VITE_FB_MESSAGING_SENDER_ID`, `VITE_FB_VAPID_KEY`) and stays off without them: see [`docs/parent-notifications-production.md`](docs/parent-notifications-production.md).

## Backfill map steps

The adventure map places a kid by `mapSteps` on their kid document, which each
approval increases by one. For approvals from before the map existed, run this
once after the server change is deployed (dry run first; it needs
`gcloud auth application-default login`):

```bash
node scripts/backfill-map-steps.mjs --project <id>           # shows what would change
node scripts/backfill-map-steps.mjs --project <id> --apply   # writes it
```

It sets the true count rather than adding, so running it again is safe.

## Pig voice

The pig's lines live in `app/src/voice/lines.json` (Spanish and English). The
clips are generated by a developer script and committed, so the app, CI and the
server never need an API key.

- Placeholder tones, no key: `npm run voice -- --placeholder` (short beeps, one
  pitch per clip, obviously fake).
- Real voice: `ELEVENLABS_API_KEY=... ELEVENLABS_VOICE_ID=... npm run voice`
  writes MP3s that replace the placeholder WAVs. Unchanged lines are skipped
  (hashes in `app/public/voice/.hashes.json`); `-- --only <id> <id>` regenerates
  specific lines.
- Commit what it writes under `app/public/voice/` (clips, `manifest.json`,
  `.hashes.json`). The key is read from your shell environment only and is never
  written to disk or sent anywhere except ElevenLabs.
- The service worker precaches the clips and `voice/manifest.json` so the pig
  talks offline.
