import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useKidSession } from './KidSessionContext.js';
import { avatarEmoji, isSpecialAvatar } from '../lib/avatars.js';
import { greetingName } from '../lib/kidName.js';
import { JoinKid } from '../screens/kid/JoinKid.js';
import { BottomTabs } from '../components/BottomTabs.js';
import { ProfileSwitcher } from '../components/ProfileSwitcher.js';
import { Spinner } from '../components/Spinner.js';
import { Logo } from '../components/Logo.js';
import { MuteToggle } from '../components/MuteToggle.js';
import { useVoice } from '../voice/VoiceContext.js';
import { ReadFirstZone, READ_FIRST_OFF } from '../voice/ReadFirst.js';
import { lockParentView } from '../lib/pin.js';
import { kidBundle, parentFb } from '../firebase.js';
import { onAuthStateChanged } from 'firebase/auth';
import { rememberKidProfile, setActiveKidAppName } from './kidProfiles.js';
import styles from './KidShell.module.css';
import { KID_TABS, kidRoutes } from './kidRoutes.js';

export function KidShell() {
  const { status, ageMode, kid, kidId, familyId } = useKidSession();
  const parentHere = useParentOnDevice();
  const { t } = useTranslation();
  const { unlock, replayCurrent } = useVoice();

  // iOS only allows audio after a gesture: unlock on the first touch, once
  useEffect(() => {
    const handler = () => unlock();
    document.addEventListener('pointerdown', handler, { once: true });
    return () => document.removeEventListener('pointerdown', handler);
  }, [unlock]);

  useEffect(() => {
    // on the ROOT element, so every token override applies to portals and
    // fixed-position chrome too, not just the subtree
    document.documentElement.dataset.ageMode = ageMode;
    return () => { delete document.documentElement.dataset.ageMode; };
  }, [ageMode]);

  // a kid is on this device: the adult view must ask for the PIN next time,
  // however it is reached (the switcher, a tab, or typing "/"). With no PIN
  // this does nothing; the parent shell then asks the parent to set one.
  useEffect(() => { if (status === 'ready') lockParentView(); }, [status]);

  // remember who is on this device (and their current name) so the profile
  // picker can offer them; also covers a kid signed in before profiles existed
  const kidName = kid?.name;
  const kidAvatar = kid?.avatar ?? null;
  useEffect(() => {
    if (status !== 'ready' || !kidId || !familyId || kidName === undefined) return;
    const appName = kidBundle().app.name;
    rememberKidProfile({ appName, kidId, familyId, name: kidName, avatar: kidAvatar });
    setActiveKidAppName(appName);
  }, [status, kidId, familyId, kidName, kidAvatar]);

  if (status === 'loading') return <main><Spinner /></main>;
  if (status === 'signed-out') return <JoinKid />;

  // 5-8: a kid who can't read yet hears each option on the first tap and
  // chooses it on the second
  return (
    <ReadFirstZone enabled={ageMode === '5-8'}>
      <header className={styles.header}>
        <Logo variant="mark" />
        <span className={styles.actions}>
          {/* who is using the app right now; tapping it is how you switch */}
          <Link to="/kid/profiles" className={ageMode === '5-8' ? `${styles.switch} ${styles.switchWords}` : styles.switch}
            aria-label={t('kidProfiles.switch')}>
            <span aria-hidden="true" className={isSpecialAvatar(kid?.avatar) ? `${styles.me} avatar-earned` : styles.me}>
              {avatarEmoji(kid?.avatar) ?? greetingName(kid?.name ?? '').charAt(0)}
            </span>
            {/* 5-8: the words under the picture, the same the voice reads */}
            {ageMode === '5-8' && <span className={styles.caption}>{t('kidProfiles.switch')}</span>}
          </Link>
          <MuteToggle />
          {/* one pig on screen is enough: "say it again" is a speech bubble */}
          <button type="button" className={styles.replay} aria-label={t('voice.pigReplay')} onClick={replayCurrent} {...READ_FIRST_OFF}>
            <span aria-hidden="true">💬</span>
          </button>
        </span>
      </header>
      <main className={styles.main}>
        <Routes>
          {kidRoutes.map((r) => <Route key={r.path} path={r.path} element={r.element} />)}
          {KID_TABS.length > 0 && (
            <Route path="*" element={<Navigate to={KID_TABS[0]!.to} replace />} />
          )}
        </Routes>
        {/* hands a shared phone back to the parent. On a kid-only phone no
            parent is signed in, so there is nothing to go back to: hidden */}
        {parentHere && (
          <div className={styles.handBack} {...READ_FIRST_OFF}>
            <ProfileSwitcher direction="to-parent" />
          </div>
        )}
      </main>
      {KID_TABS.length > 0 && <BottomTabs tabs={KID_TABS.map((tab) => ({ ...tab }))} />}
    </ReadFirstZone>
  );
}

/**
 * Whether a parent account is signed in on this device. Starts false and
 * stays false until auth says otherwise, so a kid-only phone never flashes
 * the "back to an adult" button.
 */
function useParentOnDevice(): boolean {
  const [here, setHere] = useState(() => parentFb.auth.currentUser !== null);
  useEffect(() => onAuthStateChanged(parentFb.auth, (u) => setHere(u !== null)), []);
  return here;
}
