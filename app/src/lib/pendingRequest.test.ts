import { describe, it, expect, afterEach, vi } from 'vitest';
import { forgetRequestId, holdRequestId } from './pendingRequest.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); forgetRequestId('k'); forgetRequestId('other'); });

describe('holdRequestId', () => {
  it('the same id until it is forgotten; each key has its own', () => {
    const id = holdRequestId('k');
    expect(holdRequestId('k')).toBe(id);
    expect(holdRequestId('other')).not.toBe(id);
    forgetRequestId('k');
    expect(holdRequestId('k')).not.toBe(id);
  });
  it('much later it is a new decision, not a retry', () => {
    vi.useFakeTimers();
    const id = holdRequestId('k');
    vi.advanceTimersByTime(9 * 60 * 1000);
    expect(holdRequestId('k')).toBe(id);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(holdRequestId('k')).not.toBe(id);
  });
  it('works when the browser refuses storage', () => {
    const no = () => { throw new Error('denied'); };
    vi.stubGlobal('sessionStorage', { getItem: no, setItem: no, removeItem: no });
    expect(holdRequestId('k')).toBe(holdRequestId('k'));
  });
});
