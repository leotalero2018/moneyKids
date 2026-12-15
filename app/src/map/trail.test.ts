import { describe, it, expect } from 'vitest';
import type { Pillar } from '../lib/catalog.js';
import { buildTrail, milestonesBetween, stepsToMilestone, stopPosition, trailHeight, type TrailInvoice } from './trail.js';

const at = (ms: number) => ({ toMillis: () => ms });
const approved = (id: string, category: Pillar | null, ms: number): TrailInvoice =>
  ({ id, status: 'approved', category, approvedAt: at(ms) });

describe('buildTrail', () => {
  it('a new kid: nothing done, two chests ahead', () => {
    const s = buildTrail(0, []);
    expect(s.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.every((x) => x.kind === 'next')).toBe(true);
    expect(s.filter((x) => x.milestone).map((x) => x.n)).toEqual([5, 10]);
  });

  it('the trail always ends 5 stops past the next chest', () => {
    expect(buildTrail(4, []).length).toBe(10);
    expect(buildTrail(5, []).length).toBe(15);
  });

  it('done stops take the pillar of the activity, oldest approval first', () => {
    const s = buildTrail(3, [
      approved('c', 'ideas', 300),
      // approved before approvedAt existed: its creation date stands in
      { id: 'a', status: 'approved', category: 'learn', createdAt: at(100) },
      approved('b', 'help', 200),
    ]);
    expect(s.filter((x) => x.kind === 'done').map((x) => x.pillar)).toEqual(['learn', 'help', 'ideas']);
  });

  it('a category the app does not know has no pillar', () => {
    const s = buildTrail(1, [approved('a', 'chores' as Pillar, 1)]);
    expect(s[0]!.pillar).toBeNull();
  });

  it.each(['countered', 'returned', 'draft'])('a %s invoice does not make the next stop wait', (status) => {
    expect(buildTrail(2, [{ id: 'x', status }])[2]!.kind).toBe('next');
  });

  it('sent invoices make only the next stop wait, however many there are', () => {
    const s = buildTrail(2, [{ id: 'x', status: 'sent' }, { id: 'y', status: 'sent' }]);
    expect(s.filter((x) => x.kind === 'waiting').map((x) => x.n)).toEqual([3]);
  });

  it('more steps than known invoices: the rest have no pillar', () => {
    const s = buildTrail(3, [approved('a', 'learn', 1)]);
    expect(s.filter((x) => x.kind === 'done').map((x) => x.pillar)).toEqual(['learn', null, null]);
  });

  it('fewer steps than approved invoices: follows steps', () => {
    const s = buildTrail(1, [approved('a', 'learn', 1), approved('b', 'help', 2), approved('c', 'help', 3)]);
    expect(s.filter((x) => x.kind === 'done').length).toBe(1);
  });
});

describe('milestones', () => {
  it('counts down to the chest', () => {
    expect([0, 3, 4, 5].map(stepsToMilestone)).toEqual([5, 2, 1, 5]);
  });

  it('finds the chests passed', () => {
    expect(milestonesBetween(4, 5)).toEqual([1]);
    expect(milestonesBetween(3, 11)).toEqual([1, 2]);
    expect(milestonesBetween(5, 6)).toEqual([]);
  });
});

describe('stopPosition', () => {
  it('goes up the screen and stays inside it', () => {
    const points = Array.from({ length: 60 }, (_, i) => stopPosition(i + 1, 60));
    points.forEach((p, i) => {
      expect(p.x).toBeGreaterThanOrEqual(40);
      expect(p.x).toBeLessThanOrEqual(280);
      expect(p.y).toBeGreaterThan(0);
      if (i > 0) expect(p.y).toBe(points[i - 1]!.y - 88);
    });
  });
});

describe('room for the fork', () => {
  it('opens between stop forkAfter and the next one only', () => {
    expect(stopPosition(3, 10, 3).y - stopPosition(4, 10, 3).y).toBe(88 + 280);
    expect(stopPosition(4, 10, 3).y - stopPosition(5, 10, 3).y).toBe(88);
    expect(stopPosition(2, 10, 3).y - stopPosition(3, 10, 3).y).toBe(88);
    expect(trailHeight(10, 3)).toBe(1160);
  });
});
