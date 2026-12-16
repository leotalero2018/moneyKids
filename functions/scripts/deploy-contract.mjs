// The deploy contract: what the staged artifact must contain, and what Cloud
// Build is allowed to install. Both halves live here so there is one file to
// edit, and it is imported by stage.mjs (build-time checks) and smoke.mjs
// (post-build load check) rather than shipped inside the deployed artifact.

// Exactly these functions (callables, plus the onHelperTurn and onInvoiceEvent
// Firestore triggers) must exist in the bundle.
//
// Pinned here rather than derived from src/index.ts, because deriving both
// sides from the same file means deleting an export shrinks the expected set
// too and the check passes — while the callable deploys as a deleted function.
// Adding or removing a callable is a deliberate edit to this list.
export const EXPECTED_CALLABLES = [
  'acceptCounterOffer',
  'acceptParentInvite',
  'approveInvoice',
  'createJoinCode',
  'createParentInvite',
  'mintKidToken',
  'onHelperTurn',
  'onInvoiceEvent',
  'recordPayout',
  'revokeKidAccess',
  'setDeductionRules',
  'startHelperSession',
];

// Anything NOT listed here must be inlined into the bundle. Adding an entry
// means Cloud Build has to install it, so it must be published on npm and
// declared in functions/package.json.
export const EXTERNALS = ['firebase-admin', 'firebase-functions'];

// Which packages/shared modules may contribute zero bytes to the bundle.
//
// The guard is inverted on purpose: every shared module esbuild parses must
// contribute bytes unless it is listed below, so a new
// packages/shared/src/deductions.ts carrying money arithmetic is protected the
// day it is written rather than the day someone remembers to list it.

// Legitimately empty and expected to be: barrels and type-only files.
// Exempted silently.
// TEMPORARY: catalog.ts and ideas.ts are only used by the app until the ideas
// callables import them; remove both entries then so the guard covers them.
export const SHARED_BARRELS_AND_TYPES = ['src/index.ts', 'src/catalog.ts', 'src/ideas.ts'];

// Modules absent from the bundle because the callables re-implement what they
// hold. Each prints a warning on every build: a divergence to be closed, not a
// fact to be filed away, and the next person should not read the exemption as
// "fine to be absent".
//
// Empty, and worth keeping empty. invoiceStatus.ts was here until the
// callables started consulting canTransition (#7).
export const SHARED_KNOWN_DIVERGENT = [];

// Always checked even if nothing imports them, so deleting the last caller of
// the money helpers cannot quietly drop them from the bundle.
export const REQUIRED_SHARED_MODULES = ['src/money.ts'];

// Inlined rather than installed: bundled at build time, so it must never
// appear in the generated manifest. Also the alias target, so one edit here
// drives resolution, the first-party allow-list and the manifest check.
export const INLINED_WORKSPACE_PACKAGE = '@money-kids/shared';

// Packages on the ledger path. The root lockfile governs what `test:functions`
// runs against; deploy.lock.json governs what production runs. They resolve
// independently, so a behavioural change in any of these would be untested by
// the suite that guards the money callables. Divergence here fails the build;
// divergence elsewhere is reported.
export const MONEY_CRITICAL_PACKAGES = [
  'firebase-admin',
  'firebase-functions',
  '@google-cloud/firestore',
  '@grpc/grpc-js',
];

// Packages firebase-admin declares as OPTIONAL, which the bundle nonetheless
// needs for every money mutation. An optional install that is skipped leaves
// `npm ci` exiting 0, the manifest satisfied and the bundle importing fine —
// and then every Firestore write fails in production. Their absence is silent
// and total, so the load smoke test checks they resolve.
export const REQUIRED_OPTIONAL_PACKAGES = ['@google-cloud/firestore', '@grpc/grpc-js'];
