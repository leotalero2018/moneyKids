import i18next from 'i18next';
import { formatMinor } from '@money-kids/shared';
import type { Language } from '../i18n/index.js';

const MAX_TITLE = 80;

export interface SharedInvoice {
  kidName: string; title: string; amount: number; currency: string;
  language: Language; origin: string; invoiceId: string;
}

/** Opens WhatsApp with the message written; the parent picks the chat and sends it. */
export function whatsappLink(i: SharedInvoice): string {
  // the other parent reads it, so the family's language and not this phone's
  const t = i18next.getFixedT(i.language);
  const chars = [...i.title.trim().replace(/\s+/g, ' ')];
  const title = chars.length > MAX_TITLE ? `${chars.slice(0, MAX_TITLE - 1).join('')}…` : chars.join('');
  const amount = formatMinor(i.amount, i.currency, i.language === 'en' ? 'en-US' : 'es-CO').replace(/\s/g, ' ');
  const text = [
    t('review.share.message', { name: i.kidName, title, amount }),
    t('review.share.ask'),
    `${i.origin}/invoice/${i.invoiceId}`,
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
