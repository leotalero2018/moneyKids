import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ActivityIcon } from '../components/ActivityIcon.js';
import { spokenActivity } from '../components/ActivityOption.js';
import { Money } from '../components/Money.js';
import { invoiceTitle } from '../lib/kidInvoiceView.js';
import { PILLARS } from '../lib/catalog.js';
import { withFromMap } from './fromMap.js';
import { FORK_SPAN, TRAIL_WIDTH } from './trail.js';
import type { Path } from './paths.js';
import styles from './map.module.css';

/** Where each path stands across the trail, in %, by how many there are. */
const ACROSS: Record<number, number[]> = { 1: [50], 2: [30, 70], 3: [17, 50, 83] };
/** The dotted lines stop short of the pictures and the words under them. */
const ROW_TOP = 88;
const ROW_BOTTOM = 258;

/**
 * The trail splitting in front of the avatar. `fromX` is where the avatar
 * stands and `toX` where the next stop is, in the trail's drawing units.
 */
export function MapPaths({ paths, fromX, toX }: { paths: Path[]; fromX: number; toX: number }) {
  const { t, i18n } = useTranslation();
  const isEs = i18n.language === 'es';
  const across = ACROSS[Math.max(paths.length, 1)]!;
  const branch = (percent: number) => {
    const x = (percent / 100) * TRAIL_WIDTH;
    return `M${fromX} ${FORK_SPAN} C${fromX} ${ROW_BOTTOM + 40} ${x} ${FORK_SPAN - 40} ${x} ${ROW_BOTTOM}`
      + ` M${x} ${ROW_TOP} C${x} 30 ${toX} 60 ${toX} 0`;
  };

  return (
    <>
      <svg className={styles.branches} viewBox={`0 0 ${TRAIL_WIDTH} ${FORK_SPAN}`} preserveAspectRatio="none" aria-hidden="true">
        {across.map((percent) => <path key={percent} d={branch(percent)} />)}
      </svg>
      <ul className={styles.paths} aria-label={t('map.choose')} style={{ top: ROW_TOP + 4 }}>
        {paths.length === 0 && (
          <li style={{ left: '50%' }}>
            <Link to={withFromMap('/kid/new')} className={styles.choice}>
              <span aria-hidden="true" className={styles.picture}>📷</span>
              <span className={styles.name}>{t('map.other')}</span>
            </Link>
          </li>
        )}
        {paths.map((path, i) => {
          const { activity } = path;
          const left = `${across[i]}%`;
          if (path.kind === 'unfinished') {
            const { invoice, pillar } = path;
            const name = t('map.finish', { title: invoiceTitle(invoice, activity, isEs) });
            const why = t(`map.unfinished.${invoice.status}`);
            return (
              <li key={`u:${invoice.id}`} style={{ left }}>
                <Link
                  to={withFromMap(`/kid/invoice/${invoice.id}`)} className={styles.choice}
                  data-speak={spokenActivity(name, why)} data-pillar={pillar ?? undefined}
                >
                  <span aria-hidden="true" className={styles.picture}>
                    {pillar && PILLARS.includes(pillar) ? <ActivityIcon icon={activity?.icon} category={pillar} size="lg" /> : '📷'}
                    <span className={styles.pencil}>✏️</span>
                  </span>
                  <span className={styles.name}>{name}</span>
                  {' '}
                  <span className={styles.note}>{why}</span>
                </Link>
              </li>
            );
          }
          const a = path.activity;
          const title = isEs ? a.titleEs : a.titleEn;
          return (
            <li key={a.id} style={{ left }}>
              <Link
                to={withFromMap(`/kid/new?activity=${a.id}`)} className={styles.choice}
                data-speak={spokenActivity(title, (isEs ? a.descriptionEs : a.descriptionEn) ?? '')}
                data-pillar={a.category}
              >
                <span aria-hidden="true" className={styles.picture}>
                  <ActivityIcon icon={a.icon} category={a.category} size="lg" />
                </span>
                <span className={styles.name}>{title}</span>
                {' '}
                <span className={styles.note}><Money amount={a.suggestedPrice} /></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
