import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { doc, updateDoc } from 'firebase/firestore';
import { IDEAS_CONSENT_VERSION } from '@money-kids/shared';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Button } from '../components/Button.js';
import { trackAction } from '../lib/actionLoader.js';
import { setIdeasEnabled } from '../lib/ideas.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
// same look as the voice helper's switch and dialog
import styles from '../helper/HelperSwitch.module.css';

export interface IdeasKid {
  id: string;
  ideasEnabled?: boolean;
  ideasConsent?: { byUid: string; textVersion: number } | null;
}

/**
 * The parent's switch for "✨ Más ideas", and its consent point: turning it on
 * sends the kid's topic (with the family's activity titles and prices) to
 * OpenAI, so the first time (or after the consent text changes) a dialog asks
 * first. Its own switch and record, separate from the voice helper's.
 *
 * The consent copy (ideas.parent.consent, es + en) is a draft pending Kiwi
 * legal review; bump IDEAS_CONSENT_VERSION when it changes.
 */
export function IdeasSwitch({ familyId, kid }: { familyId: string; kid: IdeasKid }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const switchRef = useRef<HTMLInputElement>(null);
  const enabled = kid.ideasEnabled === true;

  // a refused write (rules, network) must be seen: the dialog may already be closed
  async function run(work: () => Promise<void>) {
    setFailed(false);
    try {
      await trackAction(work());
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
      // the consent record stays: it is what the parent agreed to
      void run(() => setIdeasEnabled(fb, { familyId, kidId: kid.id, enabled: false }));
      return;
    }
    if (kid.ideasConsent?.textVersion === IDEAS_CONSENT_VERSION) {
      // agreed to this text already: switch on without rewriting who agreed
      void run(() => updateDoc(doc(fb.db, `families/${familyId}/kids/${kid.id}`), { ideasEnabled: true }));
      return;
    }
    setAsking(true);
  }

  async function activate() {
    setAsking(false);
    await run(() => setIdeasEnabled(fb, { familyId, kidId: kid.id, enabled: true }));
  }

  return (
    <>
      <label className={styles.row}>
        <input
          ref={switchRef} type="checkbox" role="switch" checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        {t('ideas.parent.switch')}
      </label>
      {failed && <ErrorBanner />}
      {asking && (
        <div
          className={styles.backdrop}
          onKeyDown={(e) => { if (e.key === 'Escape') cancel(); }}
        >
          <div
            className={styles.dialog} role="dialog" aria-modal="true"
            aria-label={t('ideas.parent.switch')}
          >
            <p>{t('ideas.parent.consent')}</p>
            <div className={styles.actions}>
              <Button autoFocus variant="secondary" onClick={cancel}>{t('ideas.parent.cancel')}</Button>
              <Button onClick={activate}>{t('ideas.parent.activate')}</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
