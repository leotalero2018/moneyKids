import { ICON_EMOJI, PILLAR_ICON, type ActivityIconId } from '../lib/activityIcons.js';
import styles from './ActivityIcon.module.css';
import type { Pillar } from '../lib/catalog.js';

/** An activity's picture. Unknown or missing ids fall back to the pillar's icon. */
export function ActivityIcon({ icon, category, size = 'sm' }: {
  icon?: string | null; category: Pillar; size?: 'sm' | 'lg';
}) {
  const known = icon && Object.prototype.hasOwnProperty.call(ICON_EMOJI, icon);
  const emoji = ICON_EMOJI[known ? (icon as ActivityIconId) : PILLAR_ICON[category]];
  return (
    <span aria-hidden="true" className={styles[size]}>
      {emoji}
    </span>
  );
}
