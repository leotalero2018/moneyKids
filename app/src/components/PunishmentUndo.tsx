import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMinor } from '@money-kids/shared';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { callables } from '../lib/callables.js';
import { callableErrorKey } from '../lib/callableErrors.js';
import { Button } from './Button.js';
import { ErrorBanner } from './ErrorBanner.js';
import { useCurrencyAndLocale } from './useCurrency.js';

/** Gives a punishment's money back, after asking once. The server does it at most once. */
export function PunishmentUndo({ familyId, punishmentId, amount, kidName }: {
  familyId: string; punishmentId: string; amount: number; kidName: string;
}) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const { currency, locale } = useCurrencyAndLocale();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function giveBack() {
    setBusy(true);
    setError(null);
    try {
      await callables(fb).undoPunishment({ familyId, punishmentId });
      // the returned row arrives through the ledger listener and replaces this
      setAsking(false);
    } catch (err) {
      setError(t(callableErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  if (!asking) return <Button variant="secondary" onClick={() => setAsking(true)}>{t('punish.undo')}</Button>;
  return (
    <>
      <p>{t('punish.undoAsk', { amount: currency ? formatMinor(amount, currency, locale) : '', name: kidName })}</p>
      {error && <ErrorBanner message={error} />}
      <Button onClick={giveBack}>{t('punish.undoYes')}</Button>
      <Button variant="secondary" disabled={busy} onClick={() => { setError(null); setAsking(false); }}>
        {t('common.cancel')}
      </Button>
    </>
  );
}
