import { callableErrorKey } from './callableErrors.js';

/**
 * The message a kid sees when joining with a code fails.
 *
 * Only a rejected code is blamed on the code. Every failure used to read
 * "that code doesn't work, ask for a new one", including a server that could
 * not sign tokens, so a good code was thrown away and a new one failed too.
 */
export function kidJoinErrorKey(error: unknown): string {
  const key = callableErrorKey(error, {
    'permission-denied': 'kidJoin.failed',
    'invalid-argument': 'kidJoin.failed',
    unavailable: 'kidJoin.offline',
    'deadline-exceeded': 'kidJoin.offline',
  });
  return key.startsWith('kidJoin.') ? key : 'kidJoin.trouble';
}
