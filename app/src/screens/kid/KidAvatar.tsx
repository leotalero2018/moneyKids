import { useState } from 'react';
import { useBusy } from '../../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { AvatarPicker } from '../../components/AvatarPicker.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Spinner } from '../../components/Spinner.js';
import type { AnyAvatarId } from '../../lib/avatars.js';
import styles from './KidProfiles.module.css';

/** "Choose your character": the one field a kid may write on their own doc. */
export function KidAvatar() {
  const { t } = useTranslation();
  const { db } = useFirebase();
  const navigate = useNavigate();
  const { familyId, kidId, kid, status } = useKidSession();
  const [busy, setBusy] = useBusy();
  const [error, setError] = useState(false);

  if (status !== 'ready' || !kid || !familyId || !kidId) return <div className={styles.screen}><Spinner /></div>;

  async function pick(avatar: AnyAvatarId) {
    setBusy(true);
    setError(false);
    try {
      await updateDoc(doc(db, `families/${familyId}/kids/${kidId}`), { avatar });
      navigate('/kid');
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.screen}>
      <h1>{t('avatar.pick')}</h1>
      {error && <ErrorBanner message={t('common.error')} />}
      <AvatarPicker value={kid.avatar} steps={kid.mapSteps ?? 0} onPick={(id) => void pick(id)} disabled={busy} />
    </div>
  );
}
