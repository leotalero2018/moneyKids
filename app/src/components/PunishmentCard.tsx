import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMinor } from '@money-kids/shared';
import { knownReason, REASON_PICTURE, type PunishmentEntry } from '../lib/punishments.js';
import { useVoice } from '../voice/VoiceContext.js';
import { READ_FIRST_OFF } from '../voice/ReadFirst.js';
import { spokenMoney } from '../voice/spokenMoney.js';
import { Button } from './Button.js';
import { useCurrencyAndLocale } from './useCurrency.js';
import styles from './PunishmentCard.module.css';

/** Lets a celebration that starts in the same moment take the screen first. */
const SPEAK_DELAY_MS = 300;

const asSentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/**
 * Tells a kid that money was taken away, and why, or that it came back. Calm
 * on purpose: no alarm colours, no sad sounds. Stays until they close it.
 */
export function PunishmentCard({ entry, balance, currency, autoSpeak, onDone }: {
  entry: PunishmentEntry; balance: number; currency: string; autoSpeak: boolean; onDone(): void;
}) {
  const { t } = useTranslation();
  const { locale } = useCurrencyAndLocale();
  const { speak, canSpeak } = useVoice();
  const returned = entry.type === 'punishment-undo';
  const reason = knownReason(entry.reason);
  const note = entry.note?.trim() ?? '';

  // the same words on screen and aloud; only the way to write money differs
  const words = (money: (minor: number) => string) => ({
    what: returned
      ? t('kidPunish.returned', { amount: money(entry.amount) })
      : reason && reason !== 'other'
        ? t('kidPunish.takenWhy', { amount: money(entry.amount), why: t(`kidPunish.why.${reason}`) })
        : t('kidPunish.taken', { amount: money(entry.amount) }),
    now: t('kidPunish.now', { amount: money(balance) }),
  });
  const shown = words((minor) => formatMinor(minor, currency, locale));
  const read = () => {
    const { what, now } = words((minor) => spokenMoney(minor, currency, locale));
    speak([what, note && asSentence(note), now].filter(Boolean).join(' '));
  };

  // once per entry. canSpeak turns true late on phones that list voices late
  const spoken = useRef<string | null>(null);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    if (!autoSpeak || !canSpeak || spoken.current === entry.id) return;
    const timer = setTimeout(() => { spoken.current = entry.id; readRef.current(); }, SPEAK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoSpeak, canSpeak, entry.id]);

  return (
    <section role="group" aria-label={shown.what} className={styles.card} data-testid="punishment-card">
      <span aria-hidden="true" className={styles.picture}>{returned ? '💚' : REASON_PICTURE[reason ?? 'other']}</span>
      <p className={styles.what}>{shown.what}</p>
      {note && <p className={styles.note}>“{note}”</p>}
      <p>{shown.now}</p>
      <div className={styles.actions}>
        {canSpeak && (
          <button type="button" className={styles.listen} aria-label={t('kidPunish.listen')} onClick={read} {...READ_FIRST_OFF}>
            <span aria-hidden="true">🔊</span>
          </button>
        )}
        <Button onClick={onDone}>{t('kidPunish.ok')}</Button>
      </div>
    </section>
  );
}
