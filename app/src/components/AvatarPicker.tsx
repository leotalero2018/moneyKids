import { useTranslation } from 'react-i18next';
import { AVATAR_IDS, AVATARS, type AvatarId } from '../lib/avatars.js';
import styles from './AvatarPicker.module.css';

/** A grid of big pictures; the chosen one is pressed. */
export function AvatarPicker({ value, onPick, disabled }: {
  value: string | null | undefined; onPick: (id: AvatarId) => void; disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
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
  );
}
