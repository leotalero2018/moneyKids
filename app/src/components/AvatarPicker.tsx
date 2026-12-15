import { useTranslation } from 'react-i18next';
import {
  AVATAR_IDS, AVATARS, SPECIAL_AVATAR_IDS, SPECIAL_AVATARS, stepsFor, type AnyAvatarId,
} from '../lib/avatars.js';
import styles from './AvatarPicker.module.css';

/**
 * A grid of big pictures; the chosen one is pressed. The special ones follow:
 * earned on the map, and until then shown locked with the steps left.
 */
export function AvatarPicker({ value, steps, onPick, disabled }: {
  value: string | null | undefined;
  /** the kid's steps on the map */
  steps: number;
  onPick: (id: AnyAvatarId) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className={styles.grid} role="group" aria-label={t('avatar.pick')}>
        {AVATAR_IDS.map((id) => (
          <button
            key={id} type="button" className={styles.choice} disabled={disabled}
            aria-label={t(`avatar.names.${id}`)} aria-pressed={value === id}
            onClick={() => onPick(id)}
          >
            <span aria-hidden="true">{AVATARS[id]}</span>
          </button>
        ))}
      </div>
      <h2 className={styles.special}>{t('avatar.special')}</h2>
      <div className={styles.grid} role="group" aria-label={t('avatar.special')}>
        {SPECIAL_AVATAR_IDS.map((id) => {
          const left = stepsFor(id) - steps;
          const name = t(`avatar.names.${id}`);
          const locked = left > 0;
          return (
            <button
              key={id} type="button" disabled={disabled || locked}
              className={locked ? `${styles.choice} ${styles.locked}` : `${styles.choice} avatar-earned`}
              aria-label={locked ? t('avatar.locked', { name, count: left }) : name}
              aria-pressed={value === id}
              onClick={() => onPick(id)}
            >
              <span aria-hidden="true" className={styles.pic}>{SPECIAL_AVATARS[id]}</span>
              {locked && <span aria-hidden="true" className={styles.left}>🔒 {left}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
