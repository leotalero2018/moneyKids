import { Link } from 'react-router-dom';
import { useBusy } from '../lib/actionLoader.js';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, doc, query, updateDoc } from 'firebase/firestore';
import { minorDigits, parseMajor } from '@money-kids/shared';
import { coinPilesFor, isValidCoinPiles } from '../lib/coinPiles.js';
import { MoneyInput } from '../components/MoneyInput.js';
import { CoinPile } from '../components/CoinPile.js';
import { Money } from '../components/Money.js';
import { auth, db } from '../firebase.js';
import { signOut } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import { webPush } from '../notifications/pushClient.js';
import { forgetPhoneOnSignOut } from '../notifications/notifications.js';
import { trackAction } from '../lib/actionLoader.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { callables } from '../lib/callables.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { DeductionSettings } from './DeductionSettings.js';
import { clearPin, hasPin, setPin } from '../lib/pin.js';
import { kidLaunchDone } from '../kid/kidLaunch.js';
import { listKidProfiles } from '../kid/kidProfiles.js';
import { ProfileSwitcher } from '../components/ProfileSwitcher.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { NotificationSettings } from '../components/NotificationSettings.js';
import { callableErrorKey } from '../lib/callableErrors.js';
import { saveLanguage, type Language } from '../i18n/index.js';
import styles from './Kids.module.css';

interface InviteLogEntry { id: string; createdBy: string; usedBy: string | null }

const PILE_KEYS = ['small', 'medium', 'big'] as const;

function CoinPileSettings() {
  const { t } = useTranslation();
  const { familyId, family } = useSession();
  const [texts, setTexts] = useState<Record<(typeof PILE_KEYS)[number], string> | null>(null);
  const [message, setMessage] = useState<'invalid' | 'saved' | 'error' | null>(null);
  if (!family || !familyId) return null;
  const current = coinPilesFor(family);
  const unit = 10 ** minorDigits(family.currency);
  const shown = texts ?? {
    small: String(current.small / unit), medium: String(current.medium / unit), big: String(current.big / unit),
  };

  async function save() {
    let piles: unknown;
    try {
      piles = {
        small: parseMajor(shown.small, family!.currency),
        medium: parseMajor(shown.medium, family!.currency),
        big: parseMajor(shown.big, family!.currency),
      };
    } catch {
      setMessage('invalid');
      return;
    }
    if (!isValidCoinPiles(piles)) { setMessage('invalid'); return; }
    try {
      await updateDoc(doc(db, 'families', familyId!), { coinPiles: piles });
      setMessage('saved');
    } catch {
      setMessage('error');
    }
  }

  return (
    <Card label={t('settings.coinPiles')}>
      <h2>{t('settings.coinPiles')}</h2>
      <p><small>{t('settings.coinPilesHelp')}</small></p>
      {PILE_KEYS.map((key) => (
        <div key={key}>
          <label htmlFor={`pile-${key}`}>
            {t(`settings.coinPiles${key[0]!.toUpperCase()}${key.slice(1)}`)}
          </label>
          <MoneyInput
            id={`pile-${key}`} value={shown[key]} currency={family.currency}
            onChange={(text) => { setTexts({ ...shown, [key]: text }); setMessage(null); }}
          />
        </div>
      ))}
      {/* what the kid will tap: the saved piles, drawn as the kid sees them */}
      <p><small>{t('settings.coinPilesPreview')}</small></p>
      <div className={styles.pilePreview} data-testid="pile-preview">
        {PILE_KEYS.map((key) => (
          <span key={key} className={styles.pileChip}>
            <CoinPile amount={current[key]} currency={family.currency} unit={current.small} />
            <Money amount={current[key]} />
          </span>
        ))}
      </div>
      {message === 'invalid' && <ErrorBanner message={t('settings.coinPilesInvalid')} />}
      {message === 'error' && <ErrorBanner message={t('common.error')} />}
      {message === 'saved' && <p role="status">{t('settings.coinPilesSaved')}</p>}
      <Button onClick={save}>{t('settings.coinPilesSave')}</Button>
    </Card>
  );
}

export function Settings() {
  const { t, i18n } = useTranslation();
  const fb = useFirebase();
  const { familyId } = useSession();
  const invites = useCollection<InviteLogEntry>(
    familyId ? query(collection(db, `families/${familyId}/inviteLog`)) : null,
  );
  // each section owns its error and shows it next to its own button: one
  // banner at the top of a long page is off-screen when the button is clicked
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  const [pin, setPinText] = useState('');
  const [pinSet, setPinSet] = useState(() => hasPin());

  async function invite() {
    setBusy(true);
    setInviteError(null);
    try {
      await callables(fb).createParentInvite({ familyId: familyId! });
    } catch (err) {
      setInviteError(t(callableErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.screen}>
      <h1>{t('settings.title')}</h1>
      <p><Link to="/help" className="parent-help"><span aria-hidden="true">❓</span> {t('guide.link')}</Link></p>

      <DeductionSettings />

      <CoinPileSettings />

      <Card label={t('settings.invites')}>
        <h2>{t('settings.invites')}</h2>
        <p><small>{t('settings.inviteHelp')}</small></p>
        {inviteError && <ErrorBanner message={inviteError} />}
        <Button disabled={busy} onClick={invite}>{t('settings.createInvite')}</Button>
        <ul>
          {invites.docs.map((entry) => (
            <li key={entry.id}>
              <code>{entry.id}</code>{' — '}
              {entry.usedBy ? `${t('settings.inviteUsedBy')} ${entry.usedBy}` : t('settings.inviteUnused')}
            </li>
          ))}
        </ul>
      </Card>

      <Card label={t('pin.title')}>
        <h2>{t('pin.title')}</h2>
        <p><small>{t('pin.help')}</small></p>
        {pinError && <ErrorBanner message={pinError} />}
        <label htmlFor="pin-new">{t('pin.enter')}</label>
        <input
          id="pin-new" type="password" inputMode="numeric" value={pin}
          onChange={(e) => setPinText(e.target.value)}
        />
        <Button
          onClick={async () => {
            try {
              await setPin(pin);
              setPinSet(true);
              setPinText('');
              setPinError(null);
            } catch {
              setPinError(t('pin.invalid'));
            }
          }}
        >
          {t('pin.set')}
        </Button>
        {pinSet && (
          <>
            <ProfileSwitcher direction="to-kid" />
            <Button
              variant="danger"
              onClick={() => { clearPin(); setPinSet(false); }}
            >
              {t('pin.clear')}
            </Button>
          </>
        )}
      </Card>

      <NotificationSettings />
      <SignOutCard />

      <Card label={t('settings.language')}>
        <h2>{t('settings.language')}</h2>
        <select
          aria-label={t('settings.language')} value={i18n.language}
          onChange={(e) => {
            const language = e.target.value as Language;
            saveLanguage(language);
            void i18n.changeLanguage(language);
          }}
        >
          <option value="es">Español</option>
          <option value="en">English</option>
        </select>
      </Card>
    </div>
  );
}

/**
 * The adult leaves this phone (a kid's phone they set up, say). The kids'
 * sessions are their own and stay. The PIN goes too: the next adult to sign
 * in here must not meet a PIN they never set.
 */
function SignOutCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { familyId, user } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);

  const leave = async () => {
    setFailed(false);
    try {
      await trackAction((async () => {
        if (user && familyId) await forgetPhoneOnSignOut(db, webPush, { familyId, uid: user.uid });
        await signOut(auth);
        clearPin(); // only once they are out: a failed sign-out must stay locked
      })());
      // a kid's phone goes back to the kids; from there "/" is an adult's choice
      kidLaunchDone();
      navigate(listKidProfiles().length > 0 ? '/kid' : '/', { replace: true });
    } catch {
      setFailed(true);
    }
  };

  return (
    <Card label={t('signOut.title')}>
      <h2>{t('signOut.title')}</h2>
      {failed && <ErrorBanner message={t('common.error')} />}
      {!confirming && (
        <Button variant="secondary" onClick={() => setConfirming(true)}>{t('signOut.button')}</Button>
      )}
      {confirming && (
        <div role="alertdialog" aria-label={t('signOut.button')}>
          <p>{t('signOut.confirm')}</p>
          <Button variant="danger" onClick={leave}>{t('signOut.yes')}</Button>
          <Button variant="secondary" onClick={() => setConfirming(false)}>{t('signOut.no')}</Button>
        </div>
      )}
    </Card>
  );
}
