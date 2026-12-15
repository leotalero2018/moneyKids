import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useActionPending } from '../lib/actionLoader.js';
import { Pig } from './Pig.js';
import styles from './ActionLoader.module.css';

/** Waits this long before showing, so a fast save does not flash a loader. */
export const SHOW_DELAY_MS = 150;

/**
 * The loader for every action: a bar across the top and the bobbing pig in a
 * corner. It never blocks taps: an offline write can wait a long time for the
 * server, and the screen must stay usable meanwhile.
 */
export function ActionLoader() {
  const { t } = useTranslation();
  const pending = useActionPending();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) { setShown(false); return; }
    const id = setTimeout(() => setShown(true), SHOW_DELAY_MS);
    return () => clearTimeout(id);
  }, [pending]);
  if (!shown) return null;
  return (
    <div role="status" className={styles.loader} data-testid="action-loader">
      <div className={styles.bar} aria-hidden="true" />
      <span className={styles.pig} aria-hidden="true"><Pig size={44} label="" /></span>
      <span className="visually-hidden">{t('common.loading')}</span>
    </div>
  );
}
