import { useState } from 'react';
import { useBusy } from '../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup,
} from 'firebase/auth';
import { auth } from '../firebase.js';
import { Button } from '../components/Button.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Logo } from '../components/Logo.js';
import { signInErrorKey, type SignInAction } from '../lib/signInErrors.js';
import styles from './SignIn.module.css';

export function SignIn() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();

  async function run(kind: SignInAction, action: () => Promise<unknown>) {
    setBusy(true);
    setErrorKey(null);
    try {
      await action();
    } catch (err) {
      // signInErrorKey keeps every credential failure on one message, so the
      // screen never says whether an email has an account
      const code = (err as { code?: string } | null)?.code;
      // the code goes to the console only: it is what diagnoses a broken
      // provider or domain setting, and the person at the screen cannot see it
      console.warn('sign-in failed:', code ?? err);
      setErrorKey(signInErrorKey(kind, code));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.screen}>
      <Logo variant="full" />
      <h1>{t('signIn.title')}</h1>
      {errorKey && <ErrorBanner message={t(errorKey)} />}
      <label htmlFor="email">{t('signIn.email')}</label>
      <input
        id="email" type="email" autoComplete="email" value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label htmlFor="password">{t('signIn.password')}</label>
      <input
        id="password" type="password" autoComplete="current-password" value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Button
        disabled={busy}
        onClick={() => run('signIn', () => signInWithEmailAndPassword(auth, email, password))}
      >
        {t('signIn.submit')}
      </Button>
      <Button
        variant="secondary" disabled={busy}
        onClick={() => run('create', () => createUserWithEmailAndPassword(auth, email, password))}
      >
        {t('signIn.create')}
      </Button>
      <Button
        variant="secondary" disabled={busy}
        onClick={() => run('google', () => signInWithPopup(auth, new GoogleAuthProvider()))}
      >
        {t('signIn.google')}
      </Button>
    </main>
  );
}
