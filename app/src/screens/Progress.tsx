import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { collection, limit, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { Card } from '../components/Card.js';
import { Money } from '../components/Money.js';
import { Spinner } from '../components/Spinner.js';
import { Button } from '../components/Button.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { PillarIcon } from '../components/PillarIcon.js';
import { ActivityIcon } from '../components/ActivityIcon.js';
import { avatarEmoji } from '../lib/avatars.js';
import { displayName } from '../lib/kidName.js';
import { PILLARS, type Pillar } from '../lib/catalog.js';
import {
  addWeeks, isMoneyOut, reasonFor, weekStart, weekSummary, weeklyCounts, withRunningBalance,
  type LedgerRow, type ProgressInvoice,
} from '../lib/progress.js';
import { HelperConversations, useWeekSessions } from '../helper/HelperConversations.js';
import { PunishmentUndo } from '../components/PunishmentUndo.js';
import { knownReason, REASON_PICTURE } from '../lib/punishments.js';
import { PayoutForm, type PayoutKid } from './Payouts.js';
import { PunishForm } from './PunishForm.js';
import styles from './Progress.module.css';

const PAGE = 20;
const MAX_INVOICES = 400;

interface Kid extends PayoutKid { avatar?: string | null; helperEnabled?: boolean }
interface Activity { id: string; titleEs: string; titleEn: string; icon?: string | null; category?: Pillar | null }
type Stamp = Timestamp | null | undefined;
type RawInvoice = Omit<ProgressInvoice, 'createdAt' | 'approvedAt'> & { createdAt: Stamp; approvedAt?: Stamp };
type RawLedger = Omit<LedgerRow, 'at'> & { at: Stamp };

const toDate = (s: Stamp) => (s ? s.toDate() : new Date(0));

/** "📈 Progreso": a weekly check-in per kid, and their whole wallet. */
export function Progress() {
  const { t } = useTranslation();
  const { familyId, family } = useSession();
  const kids = useCollection<Kid>(familyId ? query(collection(db, `families/${familyId}/kids`)) : null);
  // the Niños badge links here with ?kid=<id>
  const [params] = useSearchParams();
  const [pickedId, setPickedId] = useState<string | null>(params.get('kid'));
  const kid = kids.docs.find((k) => k.id === pickedId) ?? kids.docs[0];

  if (!familyId || !family || kids.loading) return <div className={styles.screen}><Spinner /></div>;
  if (kids.error) return <div className={styles.screen}><ErrorBanner /></div>;

  return (
    <div className={styles.screen}>
      <h1>{t('progress.title')}</h1>
      {kids.docs.length === 0 && <p>{t('progress.noKids')}</p>}
      {kids.docs.length > 1 && (
        <div className={styles.chips} role="group" aria-label={t('progress.pickKid')}>
          {kids.docs.map((k) => (
            <button
              key={k.id} type="button" className={styles.chip}
              aria-pressed={k.id === kid?.id} onClick={() => setPickedId(k.id)}
            >
              <span aria-hidden="true">{avatarEmoji(k.avatar) ?? displayName(k.name).charAt(0)}</span>
              {displayName(k.name)}
            </button>
          ))}
        </div>
      )}
      {/* keyed by kid: switching resets the week and the wallet paging */}
      {kid && <KidReport key={kid.id} familyId={familyId} currency={family.currency} language={family.language} kid={kid} />}
    </div>
  );
}

function KidReport({ familyId, currency, language, kid }: {
  familyId: string; currency: string; language: string; kid: Kid;
}) {
  const { t } = useTranslation();
  const thisWeek = weekStart(new Date());
  const [week, setWeek] = useState(thisWeek);
  const [pages, setPages] = useState(1);
  const isEs = language !== 'en';
  const locale = isEs ? 'es-CO' : 'en-US';

  const rawInvoices = useCollection<RawInvoice>(query(
    collection(db, `families/${familyId}/invoices`),
    where('kidId', '==', kid.id), where('status', '==', 'approved'),
    orderBy('createdAt', 'desc'), limit(MAX_INVOICES),
  ));
  const rawLedger = useCollection<RawLedger>(query(
    collection(db, `families/${familyId}/ledger`),
    where('kidId', '==', kid.id), orderBy('at', 'desc'), limit(PAGE * pages),
  ));
  const activities = useCollection<Activity>(query(collection(db, `families/${familyId}/activities`)));

  // both parents can punish and return: the history says who did
  const members = useCollection<{ displayName?: string }>(query(collection(db, `families/${familyId}/members`)));
  // a parent who signed up by email has the whole address as their name
  const memberName = (uid?: string) => members.docs.find((m) => m.id === uid)?.displayName?.split('@')[0];

  // "Ver más" changes the ledger query, and for that render the hook has no
  // docs yet: keep showing the previous page instead of an empty wallet
  const lastLedger = useRef<RawLedger[]>([]);
  if (!rawLedger.loading) lastLedger.current = rawLedger.docs;
  const ledgerDocs = rawLedger.loading ? lastLedger.current : rawLedger.docs;

  const invoices = useMemo<ProgressInvoice[]>(() => rawInvoices.docs.map((i) => ({
    ...i, createdAt: toDate(i.createdAt), approvedAt: i.approvedAt ? i.approvedAt.toDate() : null,
  })), [rawInvoices.docs]);
  const ledger = useMemo<LedgerRow[]>(() => ledgerDocs.map((e) => ({ ...e, at: toDate(e.at) })), [ledgerDocs]);
  const ledgerAt = useMemo(() => new Map(
    ledger.filter((e) => e.invoiceId && e.type !== 'payout').map((e) => [e.invoiceId!, e.at]),
  ), [ledger]);

  const weekSessions = useWeekSessions(familyId, kid.id, week);
  const withHelper = useMemo(
    () => new Set(weekSessions.sessions.map((s) => s.invoiceId).filter((id): id is string => !!id)),
    [weekSessions.sessions],
  );
  const summary = weekSummary(invoices, ledgerAt, week);
  const previous = weekSummary(invoices, ledgerAt, addWeeks(week, -1));
  const trend = weeklyCounts(invoices, ledgerAt, week);
  const maxCount = Math.max(1, ...trend.map((w) => w.count));
  const wallet = withRunningBalance(ledger, kid.spendableBalance, kid.savingsBalance);
  // a return is always newer than its punishment, so it is always loaded with it
  const returned = new Set(ledger.map((e) => e.undoes).filter(Boolean));
  const activityFor = (id: string | null) => activities.docs.find((a) => a.id === id);
  const fmtDay = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, opts);
  const delta = summary.count - previous.count;
  const atNow = week.getTime() >= thisWeek.getTime();

  return (
    <>
      <div className={styles.weekNav}>
        <button type="button" className={styles.navBtn} aria-label={t('progress.prevWeek')}
          onClick={() => setWeek(addWeeks(week, -1))}>‹</button>
        <strong data-testid="week-label">
          {t('progress.week', {
            from: fmtDay(week, { day: 'numeric', month: 'short' }),
            to: fmtDay(new Date(addWeeks(week, 1).getTime() - 1), { day: 'numeric', month: 'short' }),
          })}
        </strong>
        <button type="button" className={styles.navBtn} aria-label={t('progress.nextWeek')}
          disabled={atNow} onClick={() => setWeek(addWeeks(week, 1))}>›</button>
      </div>

      {/* a failed read must not pass for an empty week (e.g. while a new index builds) */}
      {(rawInvoices.error || rawLedger.error) && <ErrorBanner />}
      {rawInvoices.error ? null : rawInvoices.loading ? <Spinner /> : (
        <>
          <Card label={t('progress.summary')}>
            <h2>{t('progress.summary')}</h2>
            <div className={styles.stats}>
              <div className={styles.stat} data-testid="stat-tasks">
                <span className={styles.statValue}>{summary.count}</span>
                <span>{t('progress.tasks')}</span>
                <span className={delta > 0 ? styles.up : delta < 0 ? styles.down : styles.flat} data-testid="stat-delta">
                  {delta > 0 ? `▲${delta}` : delta < 0 ? `▼${-delta}` : '='} {t('progress.vsLastWeek')}
                </span>
              </div>
              <div className={styles.stat} data-testid="stat-earned">
                <span className={styles.statValue}><Money amount={summary.earned} /></span>
                <span>{t('progress.earned')}</span>
              </div>
              <div className={styles.stat} data-testid="stat-saved">
                <span className={styles.statValue}><Money amount={summary.saved} /></span>
                <span>{t('progress.saved')}</span>
              </div>
            </div>
            <p className={styles.balances} data-testid="balances">
              {t('money.spendable')}: <strong><Money amount={kid.spendableBalance} /></strong>
              {' · '}
              {t('money.savings')}: <strong><Money amount={kid.savingsBalance} /></strong>
            </p>
          </Card>

          <Card label={t('progress.learned')}>
            <h2>{t('progress.learned')}</h2>
            <ul className={styles.pillars} data-testid="pillars">
              {PILLARS.map((p) => (
                <li key={p} data-testid={`pillar-${p}`}>
                  <PillarIcon pillar={p} /> {t(`activities.pillars.${p}`)} <strong>{summary.byPillar[p]}</strong>
                </li>
              ))}
            </ul>
            {summary.items.length === 0 ? (
              <p className={styles.muted}>{t('progress.noTasks')}</p>
            ) : (
              <ul className={styles.tasks}>
                {summary.items.map((inv) => {
                  const activity = activityFor(inv.activityId);
                  const pillar = activity?.category ?? inv.category ?? null;
                  const reason = reasonFor(inv);
                  return (
                    <li key={inv.id} data-testid={`task-${inv.id}`}>
                      <span className={styles.taskHead}>
                        {pillar && <ActivityIcon icon={activity?.icon} category={pillar} />}
                        <span className={styles.taskTitle}>{activity ? (isEs ? activity.titleEs : activity.titleEn) : inv.description}</span>
                        <span className={styles.money}><Money amount={inv.approvedAmount ?? 0} /></span>
                      </span>
                      {withHelper.has(inv.id) && <span className={styles.muted}>{t('helper.usedHelper')}</span>}
                      {reason && <span className={styles.reason}><span aria-hidden="true">💬 </span>“{reason}”</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card label={t('progress.trend')}>
            <h2>{t('progress.trend')}</h2>
            <div className={styles.bars} data-testid="trend">
              {trend.map((w) => (
                <div key={w.week.getTime()} className={styles.barCol}>
                  <span className={styles.barCount}>{w.count}</span>
                  <span
                    className={w.week.getTime() === week.getTime() ? `${styles.bar} ${styles.barNow}` : styles.bar}
                    style={{ height: `${Math.max(4, (w.count / maxCount) * 64)}px` }}
                  />
                  <span className={styles.barLabel}>{fmtDay(w.week, { day: 'numeric', month: 'numeric' })}</span>
                </div>
              ))}
            </div>
            <p className={styles.muted}>{t('progress.trendTotal', { count: trend.reduce((s, w) => s + w.count, 0) })}</p>
          </Card>
          <HelperConversations
            familyId={familyId} kidId={kid.id} week={week} locale={locale} helperEnabled={kid.helperEnabled === true}
          />
        </>
      )}

      <h2 className={styles.walletTitle}>{t('progress.wallet')}</h2>
      <PayoutForm familyId={familyId} currency={currency} kid={kid} />
      <PunishForm familyId={familyId} currency={currency} kid={kid} />
      <Card label={t('progress.movements')}>
        <h3>{t('progress.movements')}</h3>
        {wallet.length === 0 && !rawLedger.loading && <p className={styles.muted}>{t('progress.noMovements')}</p>}
        <ul className={styles.ledger} data-testid="wallet">
          {wallet.map((e) => {
            const reason = e.type === 'punishment' ? knownReason(e.reason) : null;
            const by = e.type === 'punishment' || e.type === 'punishment-undo' ? memberName(e.createdBy) : undefined;
            return (
            <li key={e.id} data-testid={`entry-${e.id}`}>
              <span className={styles.muted}>{fmtDay(e.at, { day: 'numeric', month: 'short' })}</span>
              <span className={styles.entryType}>
                {e.type === 'punishment' && <span aria-hidden="true">{REASON_PICTURE[reason ?? 'other']} </span>}
                {t(`payouts.types.${e.type}`)}
                {reason && `: ${t(`punish.reasons.${reason}`).toLocaleLowerCase(locale)}`}
                {e.note ? ` — ${e.note}` : ''}
                {by && <span className={styles.by}> · {by}</span>}
              </span>
              <span className={isMoneyOut(e.type) ? styles.minus : styles.plus}>
                {isMoneyOut(e.type) ? '−' : '+'}<Money amount={e.amount} />
              </span>
              <span className={styles.after} data-testid="after">
                {t(e.balance === 'savings' ? 'progress.savingsAfter' : 'progress.spendableAfter')} <Money amount={e.after} />
              </span>
              {e.type === 'punishment' && (
                <div className={styles.undo}>
                  {returned.has(e.id)
                    ? <span className={styles.muted}>{t('punish.returned')}</span>
                    : <PunishmentUndo familyId={familyId} punishmentId={e.id} amount={e.amount} kidName={displayName(kid.name)} />}
                </div>
              )}
            </li>
            );
          })}
        </ul>
        {ledgerDocs.length >= PAGE * pages && (
          <Button variant="secondary" onClick={() => setPages(pages + 1)}>{t('progress.more')}</Button>
        )}
      </Card>
    </>
  );
}
