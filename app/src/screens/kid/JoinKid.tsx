import { useState } from 'react';
import { useBusy } from '../../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { signInWithCustomToken } from 'firebase/auth';
import { kidBundle, kidBundleFor, switchKidBundle } from '../../firebase.js';
import { callables } from '../../lib/callables.js';
import { kidJoinErrorKey } from '../../lib/kidJoinErrors.js';
import { greetingName } from '../../lib/kidName.js';
import { discardKidApp, endKidSession } from '../../kid/kidSessionReset.js';
import {
  forgetKidProfile, kidProfileFor, listKidProfiles, newKidAppName, rememberKidProfile,
} from '../../kid/kidProfiles.js';
import { Button } from '../../components/Button.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import styles from '../SignIn.module.css';

/**
 * Enter a code from the adult app.
 *
 * Plain: signs a kid in on the active app (the device's first kid, or a kid
 * whose session ended). `adding`: a NEW kid joins this device on an app of
 * their own, so the kid already here stays signed in and the two never share
 * a cache. Either way, kids who joined before are offered by name.
 */
export function JoinKid({ adding = false, onDone }: { adding?: boolean; onDone?: () => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  const others = adding ? [] : listKidProfiles().filter((p) => p.appName !== kidBundle().app.name);

  async function joinActive() {
    // a different kid may be taking over this app; start from a cache that
    // has never seen the previous kid's documents. If the erasure failed,
    // refuse the sign-in rather than seat Kid B on Kid A's cache.
    if (kidBundle().auth.currentUser) {
      try {
        await endKidSession();
      } catch {
        setError(t('kidJoin.reopen'));
        return;
      }
    }
    const fb = kidBundle();
    // uppercase here so a kid typing lowercase still works; the callable
    // validates the exact alphabet and rejects anything else
    const { data } = await callables(fb).mintKidToken({ code: code.trim().toUpperCase() });
    await signInWithCustomToken(fb.auth, data.token);
  }

  async function joinNew() {
    const fb = kidBundleFor(newKidAppName());
    try {
      const { data } = await callables(fb).mintKidToken({ code: code.trim().toUpperCase() });
      await signInWithCustomToken(fb.auth, data.token);
      const { claims } = await fb.auth.currentUser!.getIdTokenResult();
      const kidId = String(claims.kidId);
      const familyId = String(claims.familyId);
      const known = kidProfileFor(kidId);
      if (known) {
        // this kid already has a place on this device: keep that one while it
        // is still signed in (it may hold offline drafts), else replace it
        const old = kidBundleFor(known.appName);
        await old.auth.authStateReady();
        if (old.auth.currentUser) {
          await discardKidApp(fb);
          switchKidBundle(known.appName);
          return;
        }
        await discardKidApp(old);
        forgetKidProfile(known.appName);
      }
      rememberKidProfile({ appName: fb.app.name, kidId, familyId, name: known?.name ?? '' });
      switchKidBundle(fb.app.name);
    } catch (err) {
      // a failed join leaves nothing behind on the device
      await discardKidApp(fb);
      throw err;
    }
  }

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await (adding ? joinNew() : joinActive());
      onDone?.();
    } catch (err) {
      setError(t(kidJoinErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <>
      <h1>{adding ? t('kidProfiles.add') : t('kidJoin.title')}</h1>
      <p>{t('kidJoin.help')}</p>
      {error && <ErrorBanner message={error} />}
      <label htmlFor="kid-code">{t('kidJoin.code')}</label>
      <input
        id="kid-code" value={code} autoCapitalize="characters" autoComplete="off"
        onChange={(e) => setCode(e.target.value)}
      />
      <Button disabled={busy} onClick={join}>{t('kidJoin.submit')}</Button>
      {others.length > 0 && (
        <>
          <p>{t('kidProfiles.pickExisting')}</p>
          {others.map((p) => (
            <Button key={p.appName} variant="secondary" onClick={() => switchKidBundle(p.appName)}>
              {greetingName(p.name) || t('kidProfiles.unnamed')}
            </Button>
          ))}
        </>
      )}
    </>
  );
  return adding ? <section>{body}</section> : <main className={styles.screen}>{body}</main>;
}
