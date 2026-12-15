import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { HELPER_CONSENT_VERSION } from '@money-kids/shared';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Button } from '../components/Button.js';
import { trackAction } from '../lib/actionLoader.js';
import { useCollection } from '../hooks/useCollection.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { sessionsQuery } from '../lib/helperSessions.js';
import styles from './HelperSwitch.module.css';

export interface HelperKid {
  id: string;
  helperEnabled?: boolean;
  helperConsent?: { byUid: string; textVersion: number } | null;
}

/**
 * The parent's switch for the voice helper, and the consent point: turning it
 * on sends the kid's voice to OpenAI, so the first time (or after the consent
 * text changes) a dialog asks first.
 */
export function HelperSwitch({ familyId, kid }: { familyId: string; kid: HelperKid }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const switchRef = useRef<HTMLInputElement>(null);
  const kidRef = () => doc(fb.db, `families/${familyId}/kids/${kid.id}`);
  const enabled = kid.helperEnabled === true;

  // a refused write (rules, network) must be seen: the dialog may already be closed
  async function write(data: Record<string, unknown>) {
    setFailed(false);
    try {
      await trackAction(updateDoc(kidRef(), data));
    } catch {
      setFailed(true);
    }
  }

  function cancel() {
    setAsking(false);
    switchRef.current?.focus();
  }

  function onToggle(on: boolean) {
    if (!on) {
      // the consent record stays: it is what the parent agreed to, and turning
      // back on does not need to ask again
      void write({ helperEnabled: false });
      return;
    }
    if (kid.helperConsent?.textVersion === HELPER_CONSENT_VERSION) {
      void write({ helperEnabled: true });
      return;
    }
    setAsking(true);
  }

  async function activate() {
    const byUid = fb.auth.currentUser?.uid;
    if (!byUid) return;
    setAsking(false);
    await write({
      helperEnabled: true,
      helperConsent: { byUid, at: serverTimestamp(), textVersion: HELPER_CONSENT_VERSION },
    });
  }

  return (
    <>
      <label className={styles.row}>
        <input
          ref={switchRef} type="checkbox" role="switch" checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        {t('helper.title')}
      </label>
      {failed && <ErrorBanner />}
      {asking && (
        <div
          className={styles.backdrop}
          onKeyDown={(e) => { if (e.key === 'Escape') cancel(); }}
        >
          <div
            className={styles.dialog} role="dialog" aria-modal="true"
            aria-label={t('helper.title')}
          >
            <p>{t('helper.consent')}</p>
            <div className={styles.actions}>
              <Button autoFocus variant="secondary" onClick={cancel}>{t('helper.cancel')}</Button>
              <Button onClick={activate}>{t('helper.activate')}</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** ⚠️ while the helper sent this kid to an adult and no parent has read it yet. */
export function HelperFlagBadge({ familyId, kidId }: { familyId: string; kidId: string }) {
  const { t } = useTranslation();
  const { db } = useFirebase();
  const unseen = useCollection<{ id: string }>(sessionsQuery.unseenFlags(db, familyId, kidId));
  if (unseen.docs.length === 0) return null;
  return (
    <Link
      to={`/progress?kid=${encodeURIComponent(kidId)}`}
      aria-label={t('helper.flagUnseen')} className={styles.badge}
    >
      <span aria-hidden="true">⚠️</span>
    </Link>
  );
}
