import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentData } from 'firebase/firestore';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { useCollection } from '../hooks/useCollection.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { trackAction } from '../lib/actionLoader.js';
import { addWeeks } from '../lib/progress.js';
import { markSeen, sessionsQuery, toHelperSession, type HelperSession } from '../lib/helperSessions.js';
import { HelperTranscript, sessionMinutes } from './HelperTranscript.js';
import styles from './HelperConversations.module.css';

/** The kid's helper sessions that started in the week (newest first), live. */
export function useWeekSessions(familyId: string, kidId: string, week: Date) {
  const fb = useFirebase();
  const raw = useCollection<DocumentData>(
    sessionsQuery.forKidWeek(fb.db, familyId, kidId, week, addWeeks(week, 1)),
  );
  const sessions = useMemo<HelperSession[]>(
    () => raw.docs.map((d) => toHelperSession({ id: d.id, data: () => d })),
    [raw.docs],
  );
  return { sessions, loading: raw.loading, error: raw.error };
}

/** Flagged first, then newest (the query already orders by newest). */
const flaggedFirst = (list: HelperSession[]) =>
  [...list].sort((a, b) => Number(b.flagged) - Number(a.flagged));

/** "Conversaciones con el asistente": the week's sessions, ⚠️ ones on top; tap one to read it. */
export function HelperConversations({ familyId, kidId, week, helperEnabled = false, locale = 'es-CO' }: {
  familyId: string; kidId: string; week: Date; helperEnabled?: boolean; locale?: string;
}) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const { sessions, loading, error } = useWeekSessions(familyId, kidId, week);
  const [openId, setOpenId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const rows = useMemo(() => flaggedFirst(sessions), [sessions]);

  if (error) return <ErrorBanner />;
  if (loading || (!helperEnabled && rows.length === 0)) return null;

  const reasons = (s: HelperSession) =>
    s.flagReasons.map((r) => (r === 'redirect' ? t('helper.flagRedirect') : r)).join(', ');

  async function toggle(s: HelperSession) {
    const closing = openId === s.id;
    setOpenId(closing ? null : s.id);
    // only the server says what is flagged; a read marks it seen
    if (!closing && s.flagged && !s.seenByParentAt) {
      setFailed(false);
      try { await trackAction(markSeen(fb, familyId, s.id)); } catch { setFailed(true); }
    }
  }

  return (
    <Card label={t('helper.conversations')}>
      <h2>{t('helper.conversations')}</h2>
      {failed && <ErrorBanner />}
      {rows.length === 0 && <p className={styles.muted}>{t('helper.noConversations')}</p>}
      <ul className={styles.sessions}>
        {rows.map((s) => (
          <li key={s.id}>
            <button
              type="button" aria-expanded={openId === s.id}
              className={s.flagged ? `${styles.row} ${styles.rowFlagged}` : styles.row}
              onClick={() => void toggle(s)}
            >
              <span className={styles.rowTitle}>{s.activityTitle}</span>
              <span className={styles.muted}>
                {s.startedAt.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                {' · '}{t('helper.minutes', { count: sessionMinutes(s) })}
                {' · '}{t(s.invoiceId ? 'helper.withInvoice' : 'helper.withoutInvoice')}
              </span>
              {s.flagged && <span className={styles.reasons}>⚠️ {reasons(s)}</span>}
            </button>
            {openId === s.id && (
              <div className={styles.transcript}><HelperTranscript familyId={familyId} session={s} /></div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** "Lo que preguntó al asistente" on an invoice: one transcript per linked session; nothing without any. */
export function HelperInvoiceCard({ familyId, invoiceId }: { familyId: string; invoiceId: string }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const raw = useCollection<DocumentData>(sessionsQuery.forInvoice(fb.db, familyId, invoiceId));
  const sessions = useMemo(
    () => raw.docs.map((d) => toHelperSession({ id: d.id, data: () => d }))
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime()),
    [raw.docs],
  );
  if (raw.error) return <ErrorBanner />;
  if (sessions.length === 0) return null;
  return (
    <Card label={t('helper.askedTitle')}>
      <h2>{t('helper.askedTitle')}</h2>
      {sessions.map((s) => (
        <section key={s.id} aria-label={s.activityTitle}>
          {sessions.length > 1 && <h3 className={styles.muted}>{s.activityTitle}</h3>}
          <HelperTranscript familyId={familyId} session={s} />
        </section>
      ))}
    </Card>
  );
}
