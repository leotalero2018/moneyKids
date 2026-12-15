import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { HOP_MS, useMapJourney } from './useMapJourney.js';

const KEY = 'mk.map.f1.k1';
let data: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const stored = (kid = 'k1') => {
  const raw = data.get(`mk.map.f1.${kid}`);
  return raw === undefined ? undefined : JSON.parse(raw) as unknown;
};
const open = (steps: number, over: { kidId?: string; reducedMotion?: boolean } = {}) => renderHook(
  (p: { steps: number; kidId: string; reducedMotion: boolean }) => useMapJourney({ familyId: 'f1', ...p }),
  { initialProps: { steps, kidId: 'k1', reducedMotion: false, ...over } },
);
const hop = () => act(() => { vi.advanceTimersByTime(HOP_MS); });

describe('useMapJourney', () => {
  it('first opening with 12 steps: at 12, a first party with chests 1 and 2', () => {
    const { result } = open(12);
    expect(result.current).toMatchObject({ at: 12, hopping: false, party: { kind: 'first', milestones: [1, 2] } });
  });

  it('first opening with 3 steps: a first party with no chests', () => {
    expect(open(3).result.current.party).toEqual({ kind: 'first', milestones: [] });
  });

  it('first opening with 0 steps: no party; stores shown 0', () => {
    expect(open(0).result.current).toMatchObject({ at: 0, party: null });
    expect(stored()).toEqual({ shown: 0 });
  });

  it('the first party comes back until dismissed, then never again', () => {
    open(12).unmount();
    expect(stored()).toBeUndefined();
    const again = open(12);
    expect(again.result.current.party?.kind).toBe('first');
    act(() => again.result.current.dismiss());
    expect(again.result.current.party).toBeNull();
    expect(stored()).toEqual({ shown: 12 });
    again.unmount();
    expect(open(12).result.current.party).toBeNull();
  });

  it('one new step: hops from 6 to 7 in HOP_MS, no party, stores 7', () => {
    data.set(KEY, '{"shown":6}');
    const { result } = open(7);
    expect(result.current).toMatchObject({ at: 6, hopping: true, party: null });
    hop();
    expect(result.current).toMatchObject({ at: 7, hopping: false, party: null });
    expect(stored()).toEqual({ shown: 7 });
  });

  it('passing a chest: arrives at 5, then an unlock party with [1]; stored only on dismiss', () => {
    data.set(KEY, '{"shown":4}');
    const { result } = open(5);
    expect(result.current.party).toBeNull();
    hop();
    expect(result.current).toMatchObject({ at: 5, party: { kind: 'unlock', milestones: [1] } });
    expect(stored()).toEqual({ shown: 4 });
    act(() => result.current.dismiss());
    expect(result.current.party).toBeNull();
    expect(stored()).toEqual({ shown: 5 });
  });

  it('10 approvals since last time: starts 5 behind, reveals both chests', () => {
    data.set(KEY, '{"shown":2}');
    const { result } = open(12);
    expect(result.current.at).toBe(7);
    for (let i = 0; i < 5; i++) hop();
    expect(result.current).toMatchObject({ at: 12, party: { kind: 'unlock', milestones: [1, 2] } });
  });

  it('a step arriving while the map is open hops too', () => {
    data.set(KEY, '{"shown":6}');
    const { result, rerender } = open(6);
    rerender({ steps: 7, kidId: 'k1', reducedMotion: false });
    expect(result.current).toMatchObject({ at: 6, hopping: true });
    hop();
    expect(result.current.at).toBe(7);
  });

  it('reduced motion: straight to the end, party still shown', () => {
    data.set(KEY, '{"shown":4}');
    expect(open(5, { reducedMotion: true }).result.current)
      .toMatchObject({ at: 5, hopping: false, party: { kind: 'unlock', milestones: [1] } });
  });

  it.each(['junk', '{"shown":"x"}', '{"shown":-1}', 'null'])('storage holding %s: current position, no party', (raw) => {
    data.set(KEY, raw);
    expect(open(12).result.current).toMatchObject({ at: 12, hopping: false, party: null });
  });

  it('storage that throws: current position, no party, and new steps still hop', () => {
    const boom = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom });
    const { result, rerender } = open(12);
    expect(result.current).toMatchObject({ at: 12, hopping: false, party: null });
    rerender({ steps: 13, kidId: 'k1', reducedMotion: false });
    expect(result.current).toMatchObject({ at: 12, hopping: true });
    hop();
    expect(result.current).toMatchObject({ at: 13, hopping: false, party: null });
  });

  it('steps lower than stored (stale cache): shows steps, stores nothing, and does not replay', () => {
    data.set(KEY, '{"shown":9}');
    const { result, rerender } = open(7);
    expect(result.current).toMatchObject({ at: 7, hopping: false, party: null });
    expect(stored()).toEqual({ shown: 9 });
    rerender({ steps: 9, kidId: 'k1', reducedMotion: false });
    expect(result.current).toMatchObject({ at: 9, hopping: false });
  });

  it('another kid on the same phone has their own state', () => {
    data.set(KEY, '{"shown":6}');
    const { result, rerender } = open(6);
    rerender({ steps: 12, kidId: 'k2', reducedMotion: false });
    expect(result.current).toMatchObject({ at: 12, hopping: false, party: { kind: 'first', milestones: [1, 2] } });
    act(() => result.current.dismiss());
    expect(stored('k2')).toEqual({ shown: 12 });
    expect(stored('k1')).toEqual({ shown: 6 });
  });
});
