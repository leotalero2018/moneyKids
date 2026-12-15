import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useKidSession } from '../kid/KidSessionContext.js';
import { HelperSheet } from './HelperSheet.js';
import { helperSupported } from './realtimeClient.js';
import styles from './HelperSheet.module.css';

/** "🐷 Ayúdame": only for a kid whose parent switched the helper on, online, on a phone that can talk. */
export function HelperButton({ activityId }: { activityId: string }) {
  const { t } = useTranslation();
  const { familyId, kid } = useKidSession();
  const [open, setOpen] = useState(false);
  if (!familyId || !kid?.helperEnabled || !navigator.onLine || !helperSupported()) return null;
  return (
    <>
      <button type="button" className={styles.helpButton} onClick={() => setOpen(true)}>
        {t('helper.button')}
      </button>
      {open && <HelperSheet familyId={familyId} activityId={activityId} onClose={() => setOpen(false)} />}
    </>
  );
}
