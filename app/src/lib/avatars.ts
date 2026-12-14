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

/** The emoji for a stored avatar, or null when none (or an unknown one) is set. */
export function avatarEmoji(value: unknown): string | null {
  return isAvatar(value) ? AVATARS[value] : null;
}
