import type { ActivityIconId, Pillar } from '@money-kids/shared';

export { ACTIVITY_ICONS } from '@money-kids/shared';
export type { ActivityIconId } from '@money-kids/shared';

export const ICON_EMOJI: Record<ActivityIconId, string> = {
  book: '📚', teach: '🎓', lion: '🦁', bulb: '💡', helping: '🤝',
  broom: '🧹', dishes: '🍽️', plant: '🌱', dog: '🐶', cat: '🐱',
  paint: '🎨', music: '🎵', ball: '⚽', bike: '🚲', bed: '🛏️',
  tooth: '🪥', shirt: '👕', trash: '🗑️', cook: '🍳', star: '⭐',
  mic: '🎤', puzzle: '🧩',
};

/** Fallback for old activities that were saved without an `icon`. */
export const PILLAR_ICON: Record<Pillar, ActivityIconId> = {
  learn: 'book', courage: 'lion', ideas: 'bulb', help: 'helping',
};
