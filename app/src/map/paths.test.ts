import { describe, it, expect } from 'vitest';
import type { Pillar } from '../lib/catalog.js';
import type { OfferedActivity } from '../lib/offered.js';
import { choosePaths, type Path, type PathInvoice } from './paths.js';

const act = (id: string, category: Pillar, suggestedPrice = 5, repeatable = true): OfferedActivity => ({
  id, category, suggestedPrice, repeatable, titleEs: id, titleEn: id, descriptionEs: '', descriptionEn: '',
});
const inv = (id: string, status: string, activityId: string | null, ms: number | null, extra: Partial<PathInvoice> = {}): PathInvoice => ({
  id, status, activityId, description: 'x', createdAt: ms === null ? null : { toMillis: () => ms }, ...extra,
});
const ids = (paths: Path[]) => paths.map((p) => (p.kind === 'activity' ? p.activity.id : `u:${p.invoice.id}`));
const all = [act('read', 'learn', 5), act('teach', 'learn', 4), act('brave', 'courage', 8), act('idea', 'ideas', 7), act('cook', 'help', 3)];

describe('choosePaths', () => {
  it('a new kid: one from Aprender first, then other pillars', () => {
    expect(ids(choosePaths(all, []))).toEqual(['teach', 'brave', 'idea']);
  });

  it('always one from Aprender, even when those were all done most recently', () => {
    const r = choosePaths(all, [inv('1', 'approved', 'read', 90), inv('2', 'approved', 'teach', 80)]);
    expect(ids(r)).toEqual(['teach', 'brave', 'idea']);
  });

  it('the others are the ones gone longest without doing', () => {
    expect(ids(choosePaths(all, [inv('1', 'approved', 'brave', 90)]))).toEqual(['teach', 'idea', 'cook']);
  });

  it('the same input gives the same paths, in any input order', () => {
    const invoices = [inv('1', 'approved', 'brave', 90), inv('2', 'sent', 'read', 40), inv('3', 'draft', 'cook', 10)];
    const tied = [...all, act('cook2', 'help', 3), act('teach2', 'learn', 4)];
    expect(choosePaths([...tied].reverse(), [...invoices].reverse())).toEqual(choosePaths(tied, invoices));
  });

  it('unfinished goes first, and one from Aprender is still there', () => {
    expect(ids(choosePaths(all, [inv('d', 'draft', 'cook', 10)]))).toEqual(['u:d', 'teach', 'brave']);
  });

  it('an unfinished learning activity counts as the Aprender one', () => {
    expect(ids(choosePaths(all, [inv('r', 'returned', 'read', 10)]))).toEqual(['u:r', 'brave', 'idea']);
  });

  it('only the newest unfinished one takes a place', () => {
    const r = choosePaths(all, [inv('old', 'draft', 'cook', 10), inv('new', 'countered', 'idea', 20)]);
    expect(ids(r).filter((id) => id.startsWith('u:'))).toEqual(['u:new']);
  });

  it.each(['sent', 'approved'])('%s is not unfinished', (status) => {
    expect(choosePaths(all, [inv('x', status, 'cook', 10)]).every((p) => p.kind === 'activity')).toBe(true);
  });

  it('an activity with an open draft is not offered again beside it', () => {
    const r = choosePaths([act('teach', 'learn'), act('cook', 'help')], [inv('d', 'draft', 'teach', 10)]);
    expect(ids(r)).toEqual(['u:d', 'cook']);
  });

  it('an unfinished one whose activity is gone keeps its place', () => {
    const r = choosePaths(all, [inv('d', 'draft', 'retired', 10, { category: 'help' })]);
    expect(r[0]).toMatchObject({ kind: 'unfinished', activity: null, pillar: 'help' });
    expect(choosePaths([], [inv('f', 'draft', null, 10)])[0]).toMatchObject({ activity: null, pillar: null });
  });

  it('an invoice without createdAt yet is the newest', () => {
    const r = choosePaths(all, [inv('1', 'approved', 'read', 90), inv('2', 'sent', 'teach', null)]);
    expect(ids(r)[0]).toBe('read');
    expect(ids(choosePaths(all, [inv('a', 'draft', 'cook', 99), inv('b', 'draft', 'idea', null)]))[0]).toBe('u:b');
  });

  it('no Aprender left: other pillars fill all three', () => {
    const list = [act('once', 'learn', 1, false), act('brave', 'courage'), act('idea', 'ideas'), act('cook', 'help')];
    expect(ids(choosePaths(list, [inv('1', 'approved', 'once', 5)]))).toEqual(['brave', 'idea', 'cook']);
  });

  it('fewer than three pillars: fills from the same pillar', () => {
    expect(ids(choosePaths([act('read', 'learn', 5), act('teach', 'learn', 4)], []))).toEqual(['teach', 'read']);
  });

  it('one activity gives one path, none gives none', () => {
    expect(ids(choosePaths([act('cook', 'help')], []))).toEqual(['cook']);
    expect(choosePaths([], [])).toEqual([]);
  });
});
