import { describe, it, expect, afterEach } from 'vitest';
import { signOut } from 'firebase/auth';
import { kidBundle } from '../firebase.js';
import { forgetKidProfile, listKidProfiles, rememberKidProfile } from './kidProfiles.js';
import { kidLaunchDone, resetKidLaunchForTests, shouldOpenKidApp, shouldOpenKidAppWhileLocked } from './kidLaunch.js';

afterEach(() => { for (const p of listKidProfiles()) forgetKidProfile(p.appName); });

describe('shouldOpenKidApp', () => {
  it('opens the kid app when a kid has joined this phone', async () => {
    resetKidLaunchForTests(true);
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    expect(await shouldOpenKidApp()).toBe(true);
  });

  it('only once per launch: a later visit to / reaches the parent sign-in', async () => {
    resetKidLaunchForTests(true);
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    // asked twice for the same launch (React does this in development): same answer
    expect(await shouldOpenKidApp()).toBe(true);
    expect(await shouldOpenKidApp()).toBe(true);
    // once the app went to /kid, a later "/" is the parent's choice
    kidLaunchDone();
    expect(await shouldOpenKidApp()).toBe(false);
  });

  it('stays on the parent sign-in on a phone no kid has joined', async () => {
    resetKidLaunchForTests(true);
    await signOut(kidBundle().auth);
    expect(await shouldOpenKidApp()).toBe(false);
  });

  it('never redirects when the app was not launched at /', async () => {
    resetKidLaunchForTests(false);
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    expect(await shouldOpenKidApp()).toBe(false);
  });
});

describe('shouldOpenKidAppWhileLocked (a parent is signed in, the adult view locked)', () => {
  it('opens the kid app at a launch at / when a kid has joined, once', () => {
    resetKidLaunchForTests(true);
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    expect(shouldOpenKidAppWhileLocked()).toBe(true);
    expect(shouldOpenKidAppWhileLocked()).toBe(true); // same answer when asked twice
    kidLaunchDone();
    expect(shouldOpenKidAppWhileLocked()).toBe(false); // a later "/" is a choice
  });

  it('stays put with no kid on this phone, or when not launched at /', () => {
    resetKidLaunchForTests(true);
    expect(shouldOpenKidAppWhileLocked()).toBe(false);
    resetKidLaunchForTests(false);
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f1', name: 'Mia' });
    expect(shouldOpenKidAppWhileLocked()).toBe(false);
  });
});
