import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AVATARS, AVATAR_IDS, SPECIAL_AVATARS, SPECIAL_AVATAR_IDS, avatarEmoji, isAvatar, isSpecialAvatar,
  milestoneAvatar, stepsFor,
} from './avatars.js';
import es from '../i18n/es.json';
import en from '../i18n/en.json';

describe('avatars', () => {
  it('has dinosaurs, and characters for boys and girls', () => {
    for (const id of ['trex', 'dino', 'princess', 'prince', 'fairy', 'hero']) expect(isAvatar(id)).toBe(true);
    expect(AVATAR_IDS.length).toBeGreaterThanOrEqual(24);
  });

  it('maps only known ids to a picture', () => {
    expect(avatarEmoji('trex')).toBe('🦖');
    expect(avatarEmoji('banana')).toBeNull();
    expect(avatarEmoji(undefined)).toBeNull();
    expect(avatarEmoji('toString')).toBeNull();
  });

  it('matches the list the Firestore rules accept, exactly', () => {
    const rules = readFileSync(resolve(__dirname, '../../../firestore.rules'), 'utf8');
    const list = rules.match(/avatar in \[([^\]]+)\]/);
    expect(list, 'firestore.rules must list the avatars').not.toBeNull();
    const inRules = [...list![1]!.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect([...inRules].sort()).toEqual([...AVATAR_IDS].sort());
  });

  it('special avatars are new, and unlock every 5 steps', () => {
    expect(SPECIAL_AVATAR_IDS.length).toBeGreaterThanOrEqual(10);
    expect(SPECIAL_AVATAR_IDS.some((id) => isAvatar(id))).toBe(false);
    const free = Object.values(AVATARS) as string[];
    expect(Object.values(SPECIAL_AVATARS).some((e) => free.includes(e))).toBe(false);
    expect(stepsFor('robot')).toBe(5);
    expect(stepsFor('crown')).toBe(60);
    expect(milestoneAvatar(1)).toBe('robot');
    expect(milestoneAvatar(0)).toBeNull();
    expect(milestoneAvatar(13)).toBeNull();
    expect(avatarEmoji('robot')).toBe('🤖');
    expect(isSpecialAvatar('robot')).toBe(true);
    expect(isSpecialAvatar('trex')).toBe(false);
    expect(isSpecialAvatar('toString')).toBe(false);
  });

  it('the rules hold the same special avatars and steps, exactly', () => {
    const rules = readFileSync(resolve(__dirname, '../../../firestore.rules'), 'utf8');
    const map = rules.match(/specialAvatarSteps\(\) \{\s*return \{([^}]+)\}/);
    expect(map, 'firestore.rules must list the special avatars').not.toBeNull();
    const inRules = Object.fromEntries(
      [...map![1]!.matchAll(/'([a-z]+)': (\d+)/g)].map((m) => [m[1], Number(m[2])]));
    expect(inRules).toEqual(Object.fromEntries(SPECIAL_AVATAR_IDS.map((id) => [id, stepsFor(id)])));
  });

  it('every avatar has a name in both languages', () => {
    const ids = [...AVATAR_IDS, ...SPECIAL_AVATAR_IDS].sort();
    expect(Object.keys(es.avatar.names).sort()).toEqual(ids);
    expect(Object.keys(en.avatar.names).sort()).toEqual(ids);
  });
});
