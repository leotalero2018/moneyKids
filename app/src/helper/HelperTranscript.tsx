import type { DocumentData } from 'firebase/firestore';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useCollection } from '../hooks/useCollection.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Spinner } from '../components/Spinner.js';
import { toHelperTurn, turnsQuery, type HelperSession, type HelperTurn } from '../lib/helperSessions.js';
import styles from './HelperConversations.module.css';

const MAX_MINUTES = 5;

/** Minutes rounded up, at least 1: to the last turn when there is one, else the booked window (max 5). */
export function sessionMinutes(session: HelperSession, turns: HelperTurn[] = []): number {
  const last = [...turns].reverse().find((x) => x.at)?.at;
  const ms = last
    ? last.getTime() - session.startedAt.getTime()
    : Math.min(session.endsBy.getTime() - session.startedAt.getTime(), MAX_MINUTES * 60e3);
  return Math.max(1, Math.ceil(ms / 60e3));
}

/** Parent-facing text for a flag reason; the server's ids are not for display. */
export function flagReasonLabel(t: (key: string) => string, reason: string): string {
  return reason === 'redirect' || reason === 'tell_an_adult' ? t('helper.flagRedirect') : reason;
}

/** What the kid and the helper said, in order. A flag line is shown as "⚠️ <reason>". */
export function HelperTranscript({ familyId, session }: { familyId: string; session: HelperSession }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const raw = useCollection<DocumentData>(
    turnsQuery(fb.db, familyId, session.id),
  );
  const turns = useMemo(
    () => raw.docs.map((d) => toHelperTurn({ id: d.id, data: () => d })),
    [raw.docs],
  );

  if (raw.error) return <ErrorBanner />;
  if (raw.loading) return <Spinner />;
  if (turns.length === 0) {
    return <p className={styles.muted}>{t('helper.noText', { minutes: sessionMinutes(session) })}</p>;
  }
  return (
    <>
      <p className={styles.muted}>{t('helper.minutes', { count: sessionMinutes(session, turns) })}</p>
      {/* the phone writes these turns, so a parent must not read them as a record */}
      <p className={styles.muted}>{t('helper.unverified')}</p>
      <ul className={styles.chat}>
        {turns.map((turn) => (
          <li key={turn.id} className={`${styles.line} ${styles[turn.who]}`}>
            {turn.who === 'flag' ? `⚠️ ${flagReasonLabel(t, turn.text)}` : turn.text}
          </li>
        ))}
      </ul>
    </>
  );
}
