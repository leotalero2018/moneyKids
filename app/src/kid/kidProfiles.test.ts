import { describe, it, expect, beforeEach } from 'vitest';
import {
  activeKidAppName, forgetKidProfile, kidProfileFor, listKidProfiles, newKidAppName,
  rememberKidProfile, setActiveKidAppName,
} from './kidProfiles.js';
import { kv } from '../lib/storage.js';

beforeEach(() => {
  kv().removeItem('mk.kidProfiles');
  kv().removeItem('mk.kidProfiles.active');
});

describe('kid profiles on this device', () => {
  it('starts empty, on the original app name', () => {
    expect(listKidProfiles()).toEqual([]);
    expect(activeKidAppName()).toBe('kid');
  });

  it('remembers kids, updating a known app in place', () => {
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f', name: 'leon' });
    rememberKidProfile({ appName: 'kid-ab12', kidId: 'k2', familyId: 'f', name: 'zoe' });
    rememberKidProfile({ appName: 'kid', kidId: 'k1', familyId: 'f', name: 'León' });
    expect(listKidProfiles().map((p) => p.name)).toEqual(['León', 'zoe']);
    expect(kidProfileFor('k2')?.appName).toBe('kid-ab12');
  });

  it('remembers the active profile across reloads and forgets removed ones', () => {
    rememberKidProfile({ appName: 'kid-ab12', kidId: 'k2', familyId: 'f', name: 'zoe' });
    setActiveKidAppName('kid-ab12');
    expect(activeKidAppName()).toBe('kid-ab12');
    forgetKidProfile('kid-ab12');
    expect(listKidProfiles()).toEqual([]);
    expect(activeKidAppName()).toBe('kid');
  });

  it('ignores a corrupt stored list', () => {
    kv().setItem('mk.kidProfiles', '{not json');
    expect(listKidProfiles()).toEqual([]);
  });

  it('makes app names that are new and start with "kid-"', () => {
    const a = newKidAppName();
    expect(a).toMatch(/^kid-[a-z0-9]{8,}$/);
    expect(newKidAppName()).not.toBe(a);
  });
});
