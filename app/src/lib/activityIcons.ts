import type { Pillar } from './catalog.js';

/**
 * The closed set of picture ids an activity may carry. Stored as an id, never
 * as the emoji itself, so the art can change without a data migration and the
 * Firestore rules can whitelist exactly these strings.
 */
export const ACTIVITY_ICONS = [
  'book', 'teach', 'lion', 'bulb', 'helping', 'broom', 'dishes', 'plant', 'dog', 'cat',
  'paint', 'music', 'ball', 'bike', 'bed', 'tooth', 'shirt', 'trash', 'cook', 'star',
  'mic', 'puzzle',
] as const;

export type ActivityIconId = (typeof ACTIVITY_ICONS)[number];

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
