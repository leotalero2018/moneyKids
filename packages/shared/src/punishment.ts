/** Why money was taken away. A fixed list, so a kid who cannot read gets a picture and a spoken reason. */
export const PUNISH_REASONS = ['hit', 'shout', 'mess', 'ignored', 'lie', 'other'] as const;
export type PunishReason = (typeof PUNISH_REASONS)[number];

export function validatePunishReason(value: unknown): PunishReason {
  const reason = PUNISH_REASONS.find((r) => r === value);
  if (reason === undefined) throw new Error(`reason must be one of ${PUNISH_REASONS.join(', ')}`);
  return reason;
}
