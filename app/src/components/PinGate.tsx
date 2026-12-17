import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { hasPin, isParentViewLocked, unlockParentView } from '../lib/pin.js';
import { Button } from './Button.js';
import { ErrorBanner } from './ErrorBanner.js';
import { kidLaunchDone, shouldOpenKidAppWhileLocked } from '../kid/kidLaunch.js';

export function PinGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [locked, setLocked] = useState(() => isParentViewLocked());
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  // a kid's phone that a parent once signed in on: open the kids, not the PIN
  const [toKids] = useState(() => locked && shouldOpenKidAppWhileLocked());

  if (!locked) return <>{children}</>;
  if (toKids) { kidLaunchDone(); return <Navigate to="/kid" replace />; }

  return (
    <main>
      <h1>{t('pin.title')}</h1>
      {wrong && <ErrorBanner message={t('pin.wrong')} />}
      <label htmlFor="pin-entry">{t('pin.enter')}</label>
      <input
        id="pin-entry" type="password" inputMode="numeric" value={pin}
        onChange={(e) => setPin(e.target.value)}
      />
      <Button
        onClick={async () => {
          if (await unlockParentView(pin)) {
            setLocked(false);
            setWrong(false);
          } else {
            setWrong(true);
          }
        }}
      >
        {t('pin.submit')}
      </Button>
      {/* a kid who lands here must never be stuck: the kids' side needs no PIN */}
      <p className="pin-to-kids">
        <Link to="/kid" onClick={kidLaunchDone}>
          <span aria-hidden="true">🧒</span> {t('pin.toKids')}
        </Link>
      </p>
    </main>
  );
}

/**
 * Without a PIN nothing locks the adult view, so a kid can reach it by
 * typing the address. Say so until one is set. Reading the location makes it
 * re-check after every navigation, so it goes away once Settings saves a PIN.
 */
export function NoPinBanner() {
  const { t } = useTranslation();
  useLocation();
  if (hasPin()) return null;
  return (
    <p className="no-pin-banner">
      <Link to="/settings">
        <span aria-hidden="true">🔒</span> {t('pin.noPinBanner')}
      </Link>
    </p>
  );
}
