import { describe, it, expect } from 'vitest';
import { signInErrorKey } from './signInErrors.js';

describe('signInErrorKey', () => {
  it('never tells "no such account" apart from "wrong password" on sign-in', () => {
    // an enumeration leak: every credential failure must read the same
    const keys = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email']
      .map((code) => signInErrorKey('signIn', code));
    expect(new Set(keys)).toEqual(new Set(['signIn.failed']));
  });

  it('explains what to fix when creating an account', () => {
    expect(signInErrorKey('create', 'auth/weak-password')).toBe('signIn.weakPassword');
    expect(signInErrorKey('create', 'auth/invalid-email')).toBe('signIn.invalidEmail');
  });

  it('keeps an already-used email as the generic create failure', () => {
    expect(signInErrorKey('create', 'auth/email-already-in-use')).toBe('signIn.createFailed');
  });

  it('says when Google sign-in is not available instead of blaming the password', () => {
    expect(signInErrorKey('google', 'auth/operation-not-allowed')).toBe('signIn.googleUnavailable');
    expect(signInErrorKey('google', 'auth/unauthorized-domain')).toBe('signIn.googleUnavailable');
    expect(signInErrorKey('google', 'auth/popup-blocked')).toBe('signIn.popupBlocked');
  });

  it('shows nothing when the person closes the Google popup themselves', () => {
    expect(signInErrorKey('google', 'auth/popup-closed-by-user')).toBeNull();
    expect(signInErrorKey('google', 'auth/cancelled-popup-request')).toBeNull();
  });

  it('reports network and rate-limit problems for any action', () => {
    for (const action of ['signIn', 'create', 'google'] as const) {
      expect(signInErrorKey(action, 'auth/network-request-failed')).toBe('signIn.offline');
      expect(signInErrorKey(action, 'auth/too-many-requests')).toBe('signIn.tooMany');
    }
  });

  it('falls back to the action’s generic message for an unknown code', () => {
    expect(signInErrorKey('signIn', 'auth/something-new')).toBe('signIn.failed');
    expect(signInErrorKey('create', undefined)).toBe('signIn.createFailed');
    expect(signInErrorKey('google', 'auth/something-new')).toBe('signIn.googleFailed');
  });
});
