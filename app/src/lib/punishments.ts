import { PUNISH_REASONS, type PunishReason } from '@money-kids/shared';

/** The picture a kid who cannot read knows each reason by. */
export const REASON_PICTURE: Record<PunishReason, string> = {
  hit: '👊', shout: '🗣️', mess: '🧸', ignored: '🙉', lie: '🤥', other: '✏️',
};

/** Null for a reason this version of the app has no words for (a newer one added it). */
export function knownReason(reason: unknown): PunishReason | null {
  return PUNISH_REASONS.find((r) => r === reason) ?? null;
}
