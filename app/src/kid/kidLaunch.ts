import { kidBundle } from '../firebase.js';
import { listKidProfiles } from './kidProfiles.js';

// captured once, when the app starts: only a LAUNCH at "/" is redirected, never
// a later in-app visit, so a parent can still reach the sign-in on purpose
const launchedAtRoot = typeof location !== 'undefined' && location.pathname === '/';
// the launch is decided once and the answer kept: asking again (React runs
// effects twice in development) must get the same answer, not "already used"
let decision: Promise<boolean> | null = null;
let used = false;

/**
 * With no parent signed in, an app that opens at "/" on a phone where a kid
 * has joined belongs to that kid: send it to /kid. Covers apps installed
 * before the kid manifest existed, whose icon still opens "/".
 */
export function shouldOpenKidApp(): Promise<boolean> {
  if (decision) return decision;
  if (!launchedAtRoot || used) return Promise.resolve(false);
  used = true;
  decision = decide();
  return decision;
}

async function decide(): Promise<boolean> {
  if (listKidProfiles().length > 0) return true;
  // a kid who joined before profiles were recorded is still signed in
  const auth = kidBundle().auth;
  await auth.authStateReady();
  return auth.currentUser !== null;
}

/** Once the app has gone to /kid, a later "/" is a choice, not a launch. */
export function kidLaunchDone(): void {
  decision = Promise.resolve(false);
}

/** test seam */
export function resetKidLaunchForTests(atRoot: boolean): void {
  decision = null;
  used = !atRoot;
}
