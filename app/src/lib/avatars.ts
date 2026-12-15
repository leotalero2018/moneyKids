/**
 * The pictures a kid can choose to stand for them: dinosaurs and other
 * animals, and characters for boys and girls alike. Emoji, like the activity
 * icons, so they look the same size and style everywhere in the app.
 *
 * The ids are also listed in firestore.rules (avatarOk): a kid may write their
 * own `avatar`, and only these values. avatars.test.ts keeps the two in step.
 */
export const AVATARS = {
  trex: '🦖', dino: '🦕', dragon: '🐉', unicorn: '🦄',
  lion: '🦁', tiger: '🐯', panda: '🐼', koala: '🐨',
  fox: '🦊', cat: '🐱', dog: '🐶', bunny: '🐰',
  frog: '🐸', monkey: '🐵', penguin: '🐧', owl: '🦉',
  octopus: '🐙', butterfly: '🦋', shark: '🦈', turtle: '🐢',
  hero: '🦸', fairy: '🧚', mermaid: '🧜', wizard: '🧙',
  ninja: '🥷', princess: '👸', prince: '🤴', astronaut: '🧑‍🚀',
  rocket: '🚀', star: '🌟',
} as const;

export type AvatarId = keyof typeof AVATARS;
export const AVATAR_IDS = Object.keys(AVATARS) as AvatarId[];

export function isAvatar(value: unknown): value is AvatarId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AVATARS, value);
}

/** Every this many steps on the adventure map is a milestone (a 🎁). */
export const STEPS_PER_MILESTONE = 5;

/**
 * Earned on the map, one per milestone in this order. The steps each one needs
 * are also in firestore.rules (specialAvatarSteps), kept in step by
 * avatars.test.ts. Only ever add to the end: reordering would move an avatar a
 * kid already wears out of reach.
 */
export const SPECIAL_AVATARS = {
  robot: '🤖', peacock: '🦚', whale: '🐳', alien: '👽',
  flamingo: '🦩', genie: '🧞', eagle: '🦅', hedgehog: '🦔',
  ghost: '👻', parrot: '🦜', elf: '🧝', crown: '👑',
} as const;

export type SpecialAvatarId = keyof typeof SPECIAL_AVATARS;
export const SPECIAL_AVATAR_IDS = Object.keys(SPECIAL_AVATARS) as SpecialAvatarId[];
export type AnyAvatarId = AvatarId | SpecialAvatarId;

export function isSpecialAvatar(value: unknown): value is SpecialAvatarId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SPECIAL_AVATARS, value);
}

/** How many map steps unlock this avatar. */
export function stepsFor(id: SpecialAvatarId): number {
  return (SPECIAL_AVATAR_IDS.indexOf(id) + 1) * STEPS_PER_MILESTONE;
}

/** The avatar the nth milestone unlocks (1 is the first), or null past the last one. */
export function milestoneAvatar(milestone: number): SpecialAvatarId | null {
  return SPECIAL_AVATAR_IDS[milestone - 1] ?? null;
}

/** The emoji for a stored avatar, or null when none (or an unknown one) is set. */
export function avatarEmoji(value: unknown): string | null {
  if (isSpecialAvatar(value)) return SPECIAL_AVATARS[value];
  return isAvatar(value) ? AVATARS[value] : null;
}
