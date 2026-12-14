import { describe, it, expect, vi } from 'vitest';
import { callableErrorKey } from './callableErrors.js';

function err(code: string) {
  return Object.assign(new Error('x'), { code });
}

describe('callableErrorKey', () => {
  it('names the failure instead of "something went wrong"', () => {
    expect(callableErrorKey(err('functions/permission-denied'))).toBe('errors.permissionDenied');
    expect(callableErrorKey(err('functions/unauthenticated'))).toBe('errors.signedOut');
    expect(callableErrorKey(err('functions/unavailable'))).toBe('errors.offline');
    expect(callableErrorKey(err('functions/deadline-exceeded'))).toBe('errors.offline');
  });

  it('lets a screen say what a failed precondition means for it', () => {
    expect(callableErrorKey(err('functions/failed-precondition'), {
      'failed-precondition': 'payouts.insufficient',
    })).toBe('payouts.insufficient');
  });

  it('falls back to the generic message for anything else', () => {
    expect(callableErrorKey(err('functions/internal'))).toBe('common.error');
    expect(callableErrorKey(new Error('no code'))).toBe('common.error');
    expect(callableErrorKey('a string')).toBe('common.error');
  });

  it('writes the real code to the console, where it can be diagnosed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    callableErrorKey(err('functions/permission-denied'));
    expect(warn).toHaveBeenCalledWith('callable failed:', 'functions/permission-denied', 'x');
    warn.mockRestore();
  });
});
