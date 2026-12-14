import type { InvoiceStatus } from '@money-kids/shared';
import type { Pillar } from './catalog.js';

/** A picture per status, so a kid who cannot read still sees where an invoice stands. */
export const STATUS_ICON: Record<InvoiceStatus, string> = {
  draft: '✉️', sent: '⏳', countered: '💬', returned: '✏️', approved: '✅',
};

export interface ActivityRef {
  titleEs: string; titleEn: string; icon?: string | null; category?: Pillar | null;
}

/**
 * What the kid did, for showing: the activity's own title when the invoice
 * came from one, else the kid's words. Older drafts stored only the pillar's
 * name ("Aprender") as their description.
 */
export function invoiceTitle(
  invoice: { description: string }, activity: ActivityRef | null | undefined, isEs: boolean,
): string {
  if (activity) return isEs ? activity.titleEs : activity.titleEn;
  return invoice.description;
}
