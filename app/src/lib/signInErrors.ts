export type SignInAction = 'signIn' | 'create' | 'google';

const GENERIC: Record<SignInAction, string> = {
  signIn: 'signIn.failed',
  create: 'signIn.createFailed',
  google: 'signIn.googleFailed',
};

/**
 * The i18n key to show for a failed sign-in, or null to show nothing.
 *
 * Sign-in credential failures all map to one message on purpose: telling
 * "no such account" apart from "wrong password" lets anyone probe which emails
 * have accounts. Everything else gets a message that says what to do, because
 * "check the email and password" is the wrong advice when the real cause is a
 * short password, a blocked popup or Google sign-in being switched off.
 */
export function signInErrorKey(action: SignInAction, code: string | undefined): string | null {
  switch (code) {
    case 'auth/network-request-failed':
      return 'signIn.offline';
    case 'auth/too-many-requests':
      return 'signIn.tooMany';
  }
  if (action === 'create') {
    if (code === 'auth/weak-password') return 'signIn.weakPassword';
    if (code === 'auth/invalid-email') return 'signIn.invalidEmail';
  }
  if (action === 'google') {
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null;
    if (code === 'auth/popup-blocked') return 'signIn.popupBlocked';
    if (code === 'auth/operation-not-allowed' || code === 'auth/unauthorized-domain') {
      return 'signIn.googleUnavailable';
    }
  }
  return GENERIC[action];
}
