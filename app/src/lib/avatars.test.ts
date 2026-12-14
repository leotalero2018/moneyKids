import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AVATAR_IDS, avatarEmoji, isAvatar } from './avatars.js';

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
});
