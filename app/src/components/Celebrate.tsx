import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMinor } from '@money-kids/shared';
import { Pig } from './Pig.js';
import { useVoice } from '../voice/VoiceContext.js';
import { celebrationClips, type VoiceLang } from '../voice/amountClips.js';
import styles from './Celebrate.module.css';

const COINS = Array.from({ length: 14 }, (_, i) => i);
const AUTO_DISMISS_MS = 4000;

/** Pig cheers, coins fall (never under reduced motion), the pig says the amounts. */
export function Celebrate({ net, savings, currency, onDone }: {
  net: number; savings: number; currency: string; onDone?(): void;
}) {
  const { t, i18n } = useTranslation();
  const { say } = useVoice();
  const lang: VoiceLang = i18n.language?.toLowerCase().startsWith('en') ? 'en' : 'es';
  const locale = lang === 'es' ? 'es-CO' : 'en-US';
  const spoken = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  // once per celebration, even through a re-render or a StrictMode double effect
  useEffect(() => {
    if (spoken.current) return;
    spoken.current = true;
    void say(['cheer_approved', ...celebrationClips(net, savings, currency, lang)], {
      fallback: 'cheer_generic',
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => doneRef.current?.(), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={styles.overlay} data-testid="celebrate" onClick={() => onDone?.()}>
      <div className={styles.coins} aria-hidden="true">
        {COINS.map((i) => (
          <span
            key={i}
            className={styles.coin}
            style={{ '--i': i } as React.CSSProperties}
          />
        ))}
      </div>
      <div className={styles.card} role="status">
        <Pig mood="cheering" size={140} label={t('celebrate.pig')} />
        <p className={styles.title}>{t('kidNegotiation.celebrate')}</p>
        <p className={styles.amount}>
          {t('celebrate.spending', { amount: formatMinor(net, currency, locale) })}
        </p>
        {savings > 0 && (
          <p className={styles.amount}>
            {t('celebrate.savings', { amount: formatMinor(savings, currency, locale) })}
          </p>
        )}
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label={t('celebrate.close')}
        onClick={(e) => { e.stopPropagation(); onDone?.(); }}
      >
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}
