import { Link } from 'react-router-dom';
import { ActivityIcon } from './ActivityIcon.js';
import { Money } from './Money.js';
import type { Pillar } from '../lib/catalog.js';
import styles from './ActivityOption.module.css';

/** What the voice says for an activity: its title, then the parent's description. */
export function spokenActivity(title: string, description: string): string {
  const t = title.trim();
  const d = description.trim();
  if (d === '') return t;
  return /[.!?…]$/.test(t) ? `${t} ${d}` : `${t}. ${d}`;
}

/**
 * One activity for a kid who may not read yet: the picture and price they
 * recognise, the title and description for whoever reads to them, and the
 * same words for the voice (data-speak) when tapped once.
 */
export function ActivityOption({ to, title, description, icon, category, price }: {
  to: string; title: string; description: string; icon?: string | null; category: Pillar; price: number;
}) {
  const hasDescription = description.trim() !== '';
  return (
    <Link to={to} aria-label={title} data-speak={spokenActivity(title, description)} className={styles.option}>
      <span className={styles.pic}><ActivityIcon icon={icon} category={category} size="lg" /></span>
      <span className={styles.words}>
        <h3 className={styles.title}>{title}</h3>
        {hasDescription && <p className={styles.description}>{description}</p>}
      </span>
      <span className={styles.price}><Money amount={price} /></span>
    </Link>
  );
}
