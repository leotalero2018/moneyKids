import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { collection, orderBy, query, where } from 'firebase/firestore';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { Card } from '../../components/Card.js';
import { Money } from '../../components/Money.js';
import { Spinner } from '../../components/Spinner.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { ActivityIcon } from '../../components/ActivityIcon.js';
import { PunishmentList } from '../../components/PunishmentList.js';
import { Pig } from '../../components/Pig.js';
import type { InvoiceDoc } from '../../lib/invoiceActions.js';
import { STATUS_ICON, invoiceTitle, type ActivityRef } from '../../lib/kidInvoiceView.js';
import styles from './KidInvoices.module.css';

const UNSENT = ['draft', 'returned', 'countered'];
// what needs the kid first, then what waits on a parent, then what is done
const ORDER: Record<string, number> = { returned: 0, countered: 0, draft: 1, sent: 2, approved: 3 };

export function KidInvoices() {
  const { t, i18n } = useTranslation();
  const { db } = useFirebase();
  const { familyId, kidId, ageMode, status } = useKidSession();

  // the rules do not filter queries: this MUST be constrained by kidId, or
  // the whole read is denied rather than trimmed
  const invoices = useCollection<InvoiceDoc>(
    familyId && kidId
      ? query(
          collection(db, `families/${familyId}/invoices`),
          where('kidId', '==', kidId),
          orderBy('createdAt', 'desc'),
        )
      : null,
  );

  // every activity, retired ones too: an old invoice still names what it was for
  const activities = useCollection<ActivityRef>(
    familyId ? collection(db, `families/${familyId}/activities`) : null,
  );
  const byId = new Map(activities.docs.map((a) => [a.id, a]));

  if (status !== 'ready') return <div className={styles.screen}><Spinner /></div>;
  if (invoices.error) return <div className={styles.screen}><ErrorBanner /></div>;

  const approved = invoices.docs.filter((i) => i.status === 'approved');
  const approvedTotal = approved.reduce((sum, i) => sum + (i.approvedAmount ?? 0), 0);
  const isEs = i18n.language === 'es';
  // the query is newest first; a stable sort keeps that within each group
  const sorted = [...invoices.docs].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));

  return (
    <div className={styles.screen}>
      <h1>{t('kidInvoices.title')}</h1>

      {/* the spec puts earnings stats in the oldest mode only */}
      {ageMode === '12-16' && approved.length > 0 && (
        <Card label={t('kidInvoices.stats')}>
          <h2>{t('kidInvoices.stats')}</h2>
          <p data-testid="stats">
            {t('kidInvoices.statsApproved')}: <Money amount={approvedTotal} />
            {' · '}
            {t('kidInvoices.statsCount')}: {approved.length}
          </p>
        </Card>
      )}

      {invoices.loading && <Spinner />}
      {!invoices.loading && invoices.docs.length === 0 && (
        <div className={styles.empty}>
          <Pig mood="thinking" size={64} label={t('kidInvoices.empty')} />
          <p>{t('kidInvoices.empty')}</p>
          <Link to="/kid" className={styles.open}>
            <span aria-hidden="true">⭐</span> {t('kidInvoices.emptyAction')}
          </Link>
        </div>
      )}

      <ul className={styles.list}>
        {sorted.map((invoice) => {
          const activity = invoice.activityId ? byId.get(invoice.activityId) : undefined;
          const title = invoiceTitle(invoice, activity, isEs);
          const pillar = activity?.category ?? invoice.category ?? null;
          // approved for less than asked: show both, and the parent's why
          const cut = invoice.status === 'approved' && invoice.approvedAmount !== undefined
            && invoice.approvedAmount < invoice.requestedAmount;
          return (
          <li key={invoice.id} data-testid={`invoice-${invoice.id}`}>
            <Card label={title}>
              <p className={`${styles.status} ${styles[`chip_${invoice.status}`]}`} data-testid="status-chip">
                <span aria-hidden="true">{STATUS_ICON[invoice.status]}</span>{' '}
                {t(`kidInvoices.statuses.${invoice.status}`)}
              </p>
              <h3 className={styles.title}>
                {pillar && <ActivityIcon icon={activity?.icon} category={pillar} size="lg" />}
                <span>{title}</span>
              </h3>
              {cut ? (
                <div data-testid={`cut-${invoice.id}`}>
                  <p className={styles.amount}>
                    <s className={styles.asked} aria-label={t('kidInvoices.asked')}><Money amount={invoice.requestedAmount} /></s>
                    {' '}<span aria-hidden="true">➡️</span>{' '}
                    <Money amount={invoice.approvedAmount ?? 0} />
                  </p>
                  {invoice.counterOffer?.note
                    ? <p className={styles.why}><span aria-hidden="true">💬 </span>“{invoice.counterOffer.note}”</p>
                    : <p className={styles.why}>{t('kidInvoices.lessThanAsked')}</p>}
                </div>
              ) : (
                <p className={styles.amount}><Money amount={invoice.requestedAmount} /></p>
              )}

              {invoice.status === 'approved' && invoice.approvalNote && (
                <p className={styles.why} data-testid={`praise-${invoice.id}`}>
                  <span aria-hidden="true">💬 </span>“{invoice.approvalNote}”
                </p>
              )}
              {invoice.status === 'approved' && invoice.deductions && (
                <div data-testid={`paystub-${invoice.id}`} className={styles.stub}>
                  <p>{t('kidInvoices.gross')}: <Money amount={invoice.approvedAmount ?? 0} /></p>
                  {invoice.deductions.map((line) => (
                    <p key={line.nameEn}>
                      {isEs ? line.nameEs : line.nameEn}
                      {' — '}
                      {line.destination === 'savings'
                        ? t('kidInvoices.toSavings')
                        : t('kidInvoices.withheld')}
                      {': −'}<Money amount={line.amount} />
                    </p>
                  ))}
                  <p><strong>
                    {t('kidInvoices.net')}: <Money amount={invoice.netAmount ?? 0} />
                  </strong></p>
                </div>
              )}

              {/* every invoice opens: to fix it, or to see the photos, voice and answer again */}
              <Link
                to={`/kid/invoice/${invoice.id}`}
                // heard, not read: say which invoice this opens, not just "Ver"
                data-speak={`${t('kidInvoices.open')}: ${title}`}
                className={UNSENT.includes(invoice.status) ? styles.open : styles.openQuiet}
              >
                {t('kidInvoices.open')} <span aria-hidden="true">➡️</span>
              </Link>
            </Card>
          </li>
          );
        })}
      </ul>
      {familyId && kidId && <PunishmentList familyId={familyId} kidId={kidId} />}
    </div>
  );
}
