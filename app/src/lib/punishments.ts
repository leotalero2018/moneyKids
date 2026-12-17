import { PUNISH_REASONS, type PunishReason } from '@money-kids/shared';

/** The picture a kid who cannot read knows each reason by. */
export const REASON_PICTURE: Record<PunishReason, string> = {
  hit: '👊', shout: '🗣️', mess: '🧸', ignored: '🙉', lie: '🤥', other: '✏️',
};

/** Null for a reason this version of the app has no words for (a newer one added it). */
export function knownReason(reason: unknown): PunishReason | null {
  return PUNISH_REASONS.find((r) => r === reason) ?? null;
}

/** A punishment, or the return of one, as the kid's screens read it from the ledger. */
export interface PunishmentEntry {
  id: string;
  type: 'punishment' | 'punishment-undo';
  amount: number;
  at: Date;
  reason?: string;
  note?: string;
  /** on a return: the id of the punishment it gave back */
  undoes?: string;
}

/**
 * The next thing to tell the kid, oldest first. `seen` are the ones they
 * closed, `shown` the ones that were on screen. A punishment returned before
 * it was ever shown is not mentioned, and neither is its return.
 */
export function nextNotice(entries: PunishmentEntry[], seen: string[], shown: string[] = []): PunishmentEntry | null {
  const returned = new Set(entries.map((e) => e.undoes).filter(Boolean));
  const news = entries.filter((e) => !seen.includes(e.id)
    && (e.type === 'punishment' ? !returned.has(e.id) : e.undoes !== undefined && (seen.includes(e.undoes) || shown.includes(e.undoes))));
  return news.reduce<PunishmentEntry | null>((first, e) => (first && first.at <= e.at ? first : e), null);
}
