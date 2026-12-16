import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ActivityOption } from '../components/ActivityOption.js';
import { Button } from '../components/Button.js';
import celebrate from '../components/Celebrate.module.css';
import option from '../components/ActivityOption.module.css';
import type { OfferedActivity } from '../lib/offered.js';
import { withFromMap } from './fromMap.js';
import styles from './map.module.css';

/** Everything the kid can do, over the map, so nothing sends them back to Inicio. */
export function MoreActivities({ activities, ideas, onClose }: {
  activities: OfferedActivity[];
  /** a parent switched AI ideas on for this kid */
  ideas: boolean;
  onClose(): void;
}) {
  const { t, i18n } = useTranslation();
  const isEs = i18n.language === 'es';
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    card.current?.focus();
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  return (
    <div
      className={`${celebrate.overlay} ${styles.sheetOverlay}`}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
    >
      <div
        ref={card} role="dialog" aria-modal="true" aria-label={t('map.more')} tabIndex={-1}
        className={`${celebrate.card} ${styles.sheet}`}
      >
        <h2 className={celebrate.title}>{t('map.choose')}</h2>
        <ul className={styles.all}>
          {activities.map((a) => (
            <li key={a.id}>
              <ActivityOption
                to={withFromMap(`/kid/new?activity=${a.id}`)}
                title={isEs ? a.titleEs : a.titleEn} description={(isEs ? a.descriptionEs : a.descriptionEn) ?? ''}
                icon={a.icon} category={a.category} price={a.suggestedPrice}
              />
            </li>
          ))}
          <li>
            <Link to={withFromMap('/kid/new')} className={option.option}>
              <span aria-hidden="true" className={styles.camera}>📷</span>
              <span className={option.title}>{t('map.other')}</span>
            </Link>
          </li>
          {ideas && <li>
            <Link to="/kid/ideas" className={option.option} aria-label={t('ideas.kid.title')}>
              <span aria-hidden="true" className={styles.camera}>✨</span>
              <span className={option.title}>{t('ideas.kid.title')}</span>
            </Link>
          </li>}
        </ul>
        <Button variant="secondary" onClick={() => onClose()}>{t('common.close')}</Button>
      </div>
    </div>
  );
}
