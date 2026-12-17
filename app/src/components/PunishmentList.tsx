import { useTranslation } from 'react-i18next';
import { usePunishments } from '../kid/usePunishmentNotice.js';
import { knownReason, REASON_PICTURE } from '../lib/punishments.js';
import { Card } from './Card.js';
import { ErrorBanner } from './ErrorBanner.js';
import { Money } from './Money.js';
import { useCurrencyAndLocale } from './useCurrency.js';
import styles from './PunishmentList.module.css';

/** Past punishments, so a kid can look back at the why. No totals: this is not a score. */
export function PunishmentList({ familyId, kidId }: { familyId: string; kidId: string }) {
  const { t } = useTranslation();
  const { locale } = useCurrencyAndLocale();
  const { entries, error } = usePunishments(familyId, kidId);
  const returned = new Set(entries.map((e) => e.undoes).filter(Boolean));
  const taken = entries.filter((e) => e.type === 'punishment').sort((a, b) => b.at.getTime() - a.at.getTime());

  if (error) return <ErrorBanner />;
  if (taken.length === 0) return null;
  return (
    <Card label={t('kidPunish.listTitle')}>
      <h2>{t('kidPunish.listTitle')}</h2>
      <ul className={styles.list}>
        {taken.map((e) => {
          const reason = knownReason(e.reason);
          return (
            <li key={e.id} data-testid={`punishment-${e.id}`}>
              <span aria-hidden="true" className={styles.picture}>{REASON_PICTURE[reason ?? 'other']}</span>
              <div className={styles.words}>
                {reason && reason !== 'other' && <p className={styles.why}>{t(`kidPunish.why.${reason}`)}</p>}
                {e.note && <p>“{e.note}”</p>}
                <p className={styles.soft}>{e.at.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}</p>
                {returned.has(e.id) && <p><span aria-hidden="true">💚 </span>{t('kidPunish.givenBack')}</p>}
              </div>
              <span className={styles.amount}>−<Money amount={e.amount} /></span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
