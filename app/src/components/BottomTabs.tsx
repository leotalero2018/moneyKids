import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import styles from './BottomTabs.module.css';

/**
 * `end` makes a tab active only on its exact path: without it the kid's home
 * tab (/kid) matched every /kid/... page. `alsoActiveOn` lights a tab for
 * pages it has no link to, such as an invoice opened from that tab's list.
 */
export interface TabDef {
  to: string; labelKey: string; badge?: number; icon?: string;
  end?: boolean; alsoActiveOn?: string[];
}

export function BottomTabs({ tabs }: { tabs: TabDef[] }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <nav className={styles.tabs} aria-label={t('nav.inbox')}>
      {tabs.map((tab) => {
        // the count sits on the icon's corner, so it never pushes the label
        // down; screen readers get it as a description of the tab
        const badgeId = tab.badge ? `tab-badge-${tab.to.replace(/\W/g, '')}` : undefined;
        const badge = tab.badge
          ? <span className={styles.badge} aria-hidden="true">{tab.badge}</span>
          : null;
        const body = (
          <>
            {tab.icon
              ? <span className={styles.iconWrap}><span aria-hidden="true" className={styles.icon}>{tab.icon}</span>{badge}</span>
              : badge}
            <span>{t(tab.labelKey)}</span>
            {badgeId && <span id={badgeId} className="visually-hidden">{t('nav.pending', { count: tab.badge })}</span>}
          </>
        );
        // NavLink only marks itself current on its own path, so a page the
        // tab has no link to gets a plain Link marked current instead
        if (tab.alsoActiveOn?.some((prefix) => pathname.startsWith(prefix))) {
          return (
            <Link
              key={tab.to} to={tab.to} aria-label={t(tab.labelKey)} aria-describedby={badgeId} aria-current="page"
              className={`${styles.tab} ${styles.active}`}
            >
              {body}
            </Link>
          );
        }
        return (
          <NavLink
            key={tab.to} to={tab.to} end={tab.end} aria-label={t(tab.labelKey)} aria-describedby={badgeId}
            className={({ isActive }) => (isActive ? `${styles.tab} ${styles.active}` : styles.tab)}
          >
            {body}
          </NavLink>
        );
      })}
    </nav>
  );
}
