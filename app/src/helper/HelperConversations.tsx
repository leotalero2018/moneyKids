import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentData } from 'firebase/firestore';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { useCollection } from '../hooks/useCollection.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { trackAction } from '../lib/actionLoader.js';
import { addWeeks } from '../lib/progress.js';
import { markSeen, sessionsQuery, toHelperSession, type HelperSession } from '../lib/helperSessions.js';
import { HelperTranscript, flagReasonLabel } from './HelperTranscript.js';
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

const toSessions = (docs: DocumentData[]) =>
  docs.map((d) => toHelperSession({ id: d.id, data: () => d }));

/** The kid's flagged sessions the parent has not read yet, from any week, live. */
function useUnseenFlags(familyId: string, kidId: string) {
  const fb = useFirebase();
  const raw = useCollection<DocumentData>(sessionsQuery.unseenFlags(fb.db, familyId, kidId));
  const sessions = useMemo(() => toSessions(raw.docs), [raw.docs]);
  return { sessions, loading: raw.loading, error: raw.error };
}

const newestFirst = (a: HelperSession, b: HelperSession) => b.startedAt.getTime() - a.startedAt.getTime();

/**
 * Unread flagged sessions of any week first (so a flag from last week is
 * never hidden), then flagged, then the rest of the week; no duplicates.
 */
function mergeRows(unseen: HelperSession[], week: HelperSession[]): HelperSession[] {
  const byId = new Map<string, HelperSession>();
  [...unseen].sort(newestFirst).forEach((s) => byId.set(s.id, s));
  week.forEach((s) => { if (!byId.has(s.id)) byId.set(s.id, s); });
  const all = [...byId.values()];
  const rank = (s: HelperSession) => (s.flagged && !s.seenByParentAt ? 0 : s.flagged ? 1 : 2);
  return all.sort((a, b) => rank(a) - rank(b));
}

/** "Conversaciones con el asistente": unread ⚠️ ones on top, then the week's sessions; tap one to read it. */
export function HelperConversations({ familyId, kidId, week, helperEnabled = false, locale = 'es-CO' }: {
  familyId: string; kidId: string; week: Date; helperEnabled?: boolean; locale?: string;
}) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const weekSessions = useWeekSessions(familyId, kidId, week);
  const unseen = useUnseenFlags(familyId, kidId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // a session that was unread and is opened leaves the unread query at once; keep it on screen
  const [carried, setCarried] = useState<HelperSession[]>([]);
  const rows = useMemo(
    () => mergeRows(
      [...unseen.sessions, ...carried.filter((c) => c.kidId === kidId)],
      weekSessions.sessions,
    ),
    [unseen.sessions, carried, weekSessions.sessions, kidId],
  );

  // a failing query (e.g. an index still building) matters only to families using the helper
  if (weekSessions.error || unseen.error) return helperEnabled ? <ErrorBanner /> : null;
  if (weekSessions.loading || unseen.loading || (!helperEnabled && rows.length === 0)) return null;

  const reasons = (s: HelperSession) => s.flagReasons.map((r) => flagReasonLabel(t, r)).join(', ');

  async function toggle(s: HelperSession) {
    const closing = openId === s.id;
    setOpenId(closing ? null : s.id);
    // only the server says what is flagged; a read marks it seen
    if (!closing && s.flagged && !s.seenByParentAt) {
      setCarried((c) => (c.some((x) => x.id === s.id) ? c : [...c, s]));
      setFailed(false);
      try { await trackAction(markSeen(fb, familyId, s.id)); } catch { setFailed(true); }
    }
  }

  return (
    <Card label={t('helper.conversations')}>
      <h2>{t('helper.conversations')}</h2>
      {failed && <ErrorBanner />}
      {rows.length === 0 && <p className={styles.muted}>{t('helper.noConversations')}</p>}
      {/* always there, not only beside a ⚠️: a missing alert is the risk too */}
      {rows.length > 0 && <p className={styles.muted}>{t('helper.flagUnverified')}</p>}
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
  const { i18n } = useTranslation();
  const raw = useCollection<DocumentData>(sessionsQuery.forInvoice(fb.db, familyId, invoiceId));
  const sessions = useMemo(
    () => raw.docs.map((d) => toHelperSession({ id: d.id, data: () => d }))
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime()),
    [raw.docs],
  );
  // parents only: showing the transcript is the read that clears a ⚠️
  const marked = useRef(new Set<string>());
  useEffect(() => {
    sessions.forEach((s) => {
      if (!s.flagged || s.seenByParentAt || marked.current.has(s.id)) return;
      marked.current.add(s.id);
      markSeen(fb, familyId, s.id).catch(() => marked.current.delete(s.id));
    });
  }, [sessions, fb, familyId]);

  if (raw.error) return <ErrorBanner />;
  if (sessions.length === 0) return null;
  return (
    <Card label={t('helper.askedTitle')}>
      <h2>{t('helper.askedTitle')}</h2>
      {sessions.map((s) => (
        <section key={s.id} aria-label={s.activityTitle}>
          {sessions.length > 1 && <h3 className={styles.muted}>{s.activityTitle}</h3>}
          <p className={styles.muted}>
            {s.startedAt.toLocaleString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
          </p>
          <HelperTranscript familyId={familyId} session={s} />
        </section>
      ))}
    </Card>
  );
}
