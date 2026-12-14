import { describe, it, expect, vi } from 'vitest';
import { kidJoinErrorKey } from './kidJoinErrors.js';

const err = (code: string) => Object.assign(new Error('x'), { code });

describe('kidJoinErrorKey', () => {
  it('blames the code only when the server rejected the code', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // the callable answers a wrong, expired or revoked code with permission-denied
    expect(kidJoinErrorKey(err('functions/permission-denied'))).toBe('kidJoin.failed');
    expect(kidJoinErrorKey(err('functions/invalid-argument'))).toBe('kidJoin.failed');
  });

  it('asks for an adult when the problem is not the code', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // a server failure used to read "that code doesn't work, ask for a new one"
    expect(kidJoinErrorKey(err('functions/internal'))).toBe('kidJoin.trouble');
    expect(kidJoinErrorKey(err('auth/invalid-custom-token'))).toBe('kidJoin.trouble');
    expect(kidJoinErrorKey(new Error('no code'))).toBe('kidJoin.trouble');
  });

  it('says when the device is offline', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(kidJoinErrorKey(err('functions/unavailable'))).toBe('kidJoin.offline');
  });
});
