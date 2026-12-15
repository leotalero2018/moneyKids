import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pig } from '../components/Pig.js';
import { useHelperSession } from './useHelperSession.js';
import styles from './HelperSheet.module.css';

export function HelperSheet(
  { familyId, activityId, onClose }: { familyId: string; activityId: string; onClose(): void },
) {
  const { t } = useTranslation();
  const { state, turns, error, start, end } = useHelperSession({ familyId, activityId });
  useEffect(() => { start(); }, [start]);

  const spoken = turns.filter((x) => x.who !== 'flag');
  const last = spoken[spoken.length - 1];
  const helperTalking = state === 'live' && last?.who === 'helper';
  const done = state === 'ended' || state === 'error';
  const status = state === 'starting' || state === 'idle' ? t('helper.connecting')
    : state === 'live' ? t(helperTalking ? 'helper.talking' : 'helper.listening')
    : null;

  return (
    <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={t('helper.title')}>
      <Pig mood={helperTalking ? 'talking' : state === 'error' ? 'sad' : state === 'ended' ? 'cheering' : 'idle'}
        size={120} label="" />
      {status && (
        <p role="status" className={`${styles.indicator} ${helperTalking ? styles.talking : styles.listening}`}>
          <span className={styles.dot} aria-hidden="true" /> {status}
        </p>
      )}
      {state === 'error' && error && <p role="alert" className={styles.message}>{t(`helper.errors.${error}`)}</p>}
      {state === 'ended' && <p role="status" className={styles.message}>{t('helper.closing')}</p>}
      <ol className={styles.transcript} aria-live="polite">
        {spoken.map((turn, i) => (
          <li key={i} className={turn.who === 'kid' ? styles.kid : styles.helper}>{turn.text}</li>
        ))}
      </ol>
      <button type="button" className={styles.finish} onClick={done ? onClose : end}>
        {done ? t('helper.close') : t('helper.finish')}
      </button>
    </div>
  );
}
