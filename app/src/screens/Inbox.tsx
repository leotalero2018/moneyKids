import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { collection, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { Card } from '../components/Card.js';
import { Money } from '../components/Money.js';
import { Spinner } from '../components/Spinner.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { NotificationPrompt } from '../components/NotificationPrompt.js';
import type { InvoiceDoc } from '../lib/invoiceActions.js';
import { avatarEmoji } from '../lib/avatars.js';
import { requestsQuery } from '../lib/ideas.js';
import { displayName } from '../lib/kidName.js';
import { invoiceTitle, type ActivityRef } from '../lib/kidInvoiceView.js';
import kidsStyles from './Kids.module.css';
import styles from './Inbox.module.css';

interface Kid { id: string; name: string; avatar?: string | null }

/** Pending count for the tab badge; shares the query, so no extra reads. */
export function usePendingCount(): number {
  const { familyId } = useSession();
  const pending = useCollection<InvoiceDoc>(
    familyId
      ? query(collection(db, `families/${familyId}/invoices`), where('status', '==', 'sent'))
      : null,
  );
  return pending.docs.length;
}

export function Inbox() {
  const { t } = useTranslation();
  const { familyId, family } = useSession();
  const invoices = useCollection<InvoiceDoc>(
    familyId
      ? query(
          collection(db, `families/${familyId}/invoices`),
          where('status', '==', 'sent'),
          orderBy('createdAt', 'desc'),
        )
      : null,
  );
  const kids = useCollection<Kid>(familyId ? query(collection(db, `families/${familyId}/kids`)) : null);
  // the kids' "✨ Más ideas" requests wait on their own screen; this is the way in
  const ideas = useCollection<{ id: string }>(familyId ? requestsQuery.pending(db, familyId) : null);
  const activities = useCollection<ActivityRef & { id: string }>(
    familyId ? query(collection(db, `families/${familyId}/activities`)) : null,
  );
  const kidFor = (kidId: string) => kids.docs.find((k) => k.id === kidId);
  const nameFor = (kidId: string) => {
    const kid = kidFor(kidId);
    return kid ? displayName(kid.name) : kidId;
  };
  const isEs = family?.language !== 'en';

  if (invoices.loading) return <div className={kidsStyles.screen}><Spinner /></div>;
  if (invoices.error) return <div className={kidsStyles.screen}><ErrorBanner /></div>;

  return (
    <div className={kidsStyles.screen}>
      <h1>{t('inbox.title')}</h1>
      <NotificationPrompt />
      {ideas.docs.length > 0 && (
        <Link to="/ideas" className={`${styles.card} ${styles.ideas}`}>
          <span aria-hidden="true" className={styles.pic}>✨</span>
          <strong className={styles.body}>{t('ideas.parent.inboxCard', { n: ideas.docs.length })}</strong>
          <span aria-hidden="true">›</span>
        </Link>
      )}
      {invoices.docs.length === 0 && (
        <>
          <p>{t('inbox.empty')}</p>
          <p><Link to="/help" className="parent-help"><span aria-hidden="true">❓</span> {t('guide.emptyHint')}</Link></p>
        </>
      )}
      <ul className={styles.list}>
        {invoices.docs.map((invoice) => {
          const activity = activities.docs.find((a) => a.id === invoice.activityId);
          const avatar = avatarEmoji(kidFor(invoice.kidId)?.avatar);
          const photos = invoice.photoPaths?.length ?? 0;
          return (
            <li key={invoice.id}>
              <Link to={`/invoice/${invoice.id}`} className={styles.card} aria-label={nameFor(invoice.kidId)}>
                <span aria-hidden="true" className={avatar ? styles.pic : styles.initial}>
                  {avatar ?? nameFor(invoice.kidId).charAt(0)}
                </span>
                <span className={styles.body}>
                  <strong>{nameFor(invoice.kidId)}</strong>
                  <span className={styles.what}>
                    {activity?.icon && <span aria-hidden="true">{activity.icon} </span>}
                    {invoiceTitle(invoice, activity, isEs)}
                  </span>
                  <span className={styles.evidence}>
                    {photos > 0 && <span>📷 {photos}</span>}
                    {invoice.voicePath && <span>🎤</span>}
                    {!photos && !invoice.voicePath && <span>{t('review.noEvidence')}</span>}
                  </span>
                </span>
                <span className={styles.amount}><Money amount={invoice.requestedAmount} /></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
