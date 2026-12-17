import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMinor, PUNISH_REASONS, type PunishReason } from '@money-kids/shared';
import { useBusy } from '../lib/actionLoader.js';
import { callables } from '../lib/callables.js';
import { callableErrorKey } from '../lib/callableErrors.js';
import { parseAmountInput } from '../lib/amountInput.js';
import { displayName } from '../lib/kidName.js';
import { forgetRequestId, holdRequestId } from '../lib/pendingRequest.js';
import { REASON_PICTURE } from '../lib/punishments.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useCurrencyAndLocale } from '../components/useCurrency.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import type { PayoutKid } from './Payouts.js';
import styles from './PunishForm.module.css';

/**
 * Taking money away as a punishment. Two steps on purpose: the second says
 * what the balance will be, a pause for whoever is angry.
 */
export function PunishForm({ familyId, currency, kid }: { familyId: string; currency: string; kid: PayoutKid }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const { locale } = useCurrencyAndLocale();
  const [reason, setReason] = useState<PunishReason | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  // frozen when asking: the live balance already drops while the call returns
  const [asking, setAsking] = useState<{ reason: PunishReason; minor: number; before: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  // one id until we know what happened to it, whatever is edited meanwhile: if
  // an answer is lost after the server took the money, trying again must not
  // take it twice
  const requestKey = `mk.punishing.${familyId}.${kid.id}`;

  const name = displayName(kid.name);
  const money = (minor: number) => formatMinor(minor, currency, locale);
  const tooMuch = () => t('punish.tooMuch', { name, amount: money(kid.spendableBalance) });
  const nothing = kid.spendableBalance <= 0;

  function ask() {
    setError(null);
    if (!reason) { setError(t('punish.needReason')); return; }
    if (reason === 'other' && note.trim() === '') { setError(t('punish.needNote')); return; }
    let minor: number;
    try {
      minor = parseAmountInput(amount, currency);
    } catch {
      setError(t('payouts.badAmount'));
      return;
    }
    if (minor > kid.spendableBalance) { setError(tooMuch()); return; }
    setAsking({ reason, minor, before: kid.spendableBalance });
  }

  async function take() {
    if (!asking) return;
    const words = note.trim();
    setBusy(true);
    setError(null);
    try {
      const { data } = await callables(fb).punishKid({
        familyId, kidId: kid.id, amount: asking.minor, reason: asking.reason, note: words,
        requestId: holdRequestId(requestKey),
      });
      forgetRequestId(requestKey);
      setAsking(null);
      setReason(null);
      setAmount('');
      setNote('');
      // an earlier try whose answer was lost had done it: nothing moved now
      if (!data.taken) setError(t('punish.alreadyTaken'));
    } catch (err) {
      const errorKey = callableErrorKey(err, {
        'failed-precondition': 'punish.tooMuch', 'already-exists': 'punish.alreadyTaken',
      });
      if (errorKey === 'punish.alreadyTaken') {
        // the earlier try did go through, and this one is different: say so,
        // and let a parent who still wants a second one start again
        forgetRequestId(requestKey);
        setAsking(null);
      }
      setError(errorKey === 'punish.tooMuch' ? tooMuch() : t(errorKey));
    } finally {
      setBusy(false);
    }
  }

  return (
    // not labelled with the kid's name: the payout card above already is
    <Card label={t('punish.title')}>
      <h2>{t('punish.heading', { name })}</h2>
      {asking ? (
        <>
          <p className={styles.ask}>
            {t('punish.ask', {
              name, amount: money(asking.minor), before: money(asking.before), after: money(asking.before - asking.minor),
            })}
          </p>
          {error && <ErrorBanner message={error} />}
          <div className={styles.actions}>
            <Button onClick={take} disabled={busy}>{t('punish.yes')}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setAsking(null); setError(null); }}>
              {t('common.cancel')}
            </Button>
          </div>
        </>
      ) : (
        <>
          {nothing && <p>{t('punish.nothing', { name })}</p>}
          {error && <ErrorBanner message={error} />}
          <p id={`what-${kid.id}`} className={styles.question}>{t('punish.what')}</p>
          <div role="radiogroup" aria-labelledby={`what-${kid.id}`} className={styles.reasons}>
            {PUNISH_REASONS.map((r) => (
              <label key={r} className={styles.reason}>
                <input type="radio" name={`reason-${kid.id}`} checked={reason === r} onChange={() => setReason(r)} />
                <span aria-hidden="true" className={styles.picture}>{REASON_PICTURE[r]}</span>
                {t(`punish.reasons.${r}`)}
              </label>
            ))}
          </div>

          <label htmlFor={`take-${kid.id}`}>{t('punish.amount')}</label>
          <input
            id={`take-${kid.id}`} inputMode="decimal" value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />

          <label htmlFor={`why-${kid.id}`}>{t(reason === 'other' ? 'punish.noteOther' : 'punish.note', { name })}</label>
          <input
            id={`why-${kid.id}`} value={note} maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />

          <Button disabled={nothing} onClick={ask}>{t('punish.submit')}</Button>
        </>
      )}
    </Card>
  );
}
