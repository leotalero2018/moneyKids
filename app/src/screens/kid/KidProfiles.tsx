import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { kidBundle, switchKidBundle } from '../../firebase.js';
import { listKidProfiles } from '../../kid/kidProfiles.js';
import { greetingName } from '../../lib/kidName.js';
import { avatarEmoji, isSpecialAvatar } from '../../lib/avatars.js';
import { Button } from '../../components/Button.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { hasPin, verifyPin } from '../../lib/pin.js';
import { JoinKid } from './JoinKid.js';
import { PictureLabel } from '../../components/PictureLabel.js';
import { READ_FIRST_OFF } from '../../voice/ReadFirst.js';
import styles from './KidProfiles.module.css';

/**
 * "Who are you?" — every kid who has joined this phone, one tap each, plus a
 * way to add another with a code. Switching needs no PIN: siblings share the
 * phone, and a parent still reviews every invoice.
 */
export function KidProfiles() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  // adding a kid is a grown-up's job: with a PIN set, it asks for it first
  const [askPin, setAskPin] = useState(false);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const current = kidBundle().app.name;
  const profiles = listKidProfiles();

  if (askPin) {
    return (
      // an adult's step (PIN, then the join code): acts at once, never read first
      <div className={styles.screen} {...READ_FIRST_OFF}>
        <button type="button" className={styles.back} aria-label={t('kidNew.backToPillars')}
          onClick={() => { setAskPin(false); setPin(''); setWrong(false); }}><PictureLabel picture="⬅️" label={t('kidNew.backToPillars')} /></button>
        <h1>{t('pin.title')}</h1>
        <p>{t('kidProfiles.addNeedsAdult')}</p>
        {wrong && <ErrorBanner message={t('pin.wrong')} />}
        <label htmlFor="add-pin">{t('pin.enter')}</label>
        <input id="add-pin" type="password" inputMode="numeric" value={pin}
          onChange={(e) => setPin(e.target.value)} />
        <Button onClick={async () => {
          if (await verifyPin(pin)) { setAskPin(false); setPin(''); setWrong(false); setAdding(true); }
          else setWrong(true);
        }}>
          {t('pin.submit')}
        </Button>
      </div>
    );
  }

  if (adding) {
    return (
      // an adult's step (PIN, then the join code): acts at once, never read first
      <div className={styles.screen} {...READ_FIRST_OFF}>
        <button type="button" className={styles.back} aria-label={t('kidNew.backToPillars')}
          onClick={() => setAdding(false)}><PictureLabel picture="⬅️" label={t('kidNew.backToPillars')} /></button>
        <JoinKid adding onDone={() => navigate('/kid')} />
      </div>
    );
  }

  return (
    <div className={styles.screen}>
      <h1>{t('kidProfiles.title')}</h1>
      <div className={styles.grid}>
        {profiles.map((p) => {
          const name = greetingName(p.name) || t('kidProfiles.unnamed');
          return (
            <button
              key={p.appName} type="button" className={styles.profile}
              aria-current={p.appName === current ? 'true' : undefined}
              onClick={() => { switchKidBundle(p.appName); navigate('/kid'); }}
            >
              <span aria-hidden="true" className={isSpecialAvatar(p.avatar) ? `${styles.avatarPic} avatar-earned`
                : avatarEmoji(p.avatar) ? styles.avatarPic : styles.avatar}>
                {avatarEmoji(p.avatar) ?? name.charAt(0)}
              </span>
              <span>{name}</span>
            </button>
          );
        })}
      </div>
      <Button variant="secondary" onClick={() => (hasPin() ? setAskPin(true) : setAdding(true))}>
        <span aria-hidden="true">➕</span> {t('kidProfiles.add')}
      </Button>
    </div>
  );
}
