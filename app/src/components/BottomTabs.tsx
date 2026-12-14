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
        const body = (
          <>
            {tab.icon && <span aria-hidden="true" className={styles.icon}>{tab.icon}</span>}
            <span>{t(tab.labelKey)}</span>
            {tab.badge ? <span className={styles.badge}>{tab.badge}</span> : null}
          </>
        );
        // NavLink only marks itself current on its own path, so a page the
        // tab has no link to gets a plain Link marked current instead
        if (tab.alsoActiveOn?.some((prefix) => pathname.startsWith(prefix))) {
          return (
            <Link
              key={tab.to} to={tab.to} aria-label={t(tab.labelKey)} aria-current="page"
              className={`${styles.tab} ${styles.active}`}
            >
              {body}
            </Link>
          );
        }
        return (
          <NavLink
            key={tab.to} to={tab.to} end={tab.end} aria-label={t(tab.labelKey)}
            className={({ isActive }) => (isActive ? `${styles.tab} ${styles.active}` : styles.tab)}
          >
            {body}
          </NavLink>
        );
      })}
    </nav>
  );
}
