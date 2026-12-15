import { useState } from 'react';
import { useBusy } from '../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { callables } from '../lib/callables.js';
import { callableErrorKey } from '../lib/callableErrors.js';
import { parseAmountInput } from '../lib/amountInput.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Money } from '../components/Money.js';

export interface PayoutKid {
  id: string; name: string;
  spendableBalance: number; savingsBalance: number;
}

/** Recording real money handed to a kid. Lives in Progreso's wallet section. */
export function PayoutForm({ familyId, currency, kid }: { familyId: string; currency: string; kid: PayoutKid }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const [amount, setAmount] = useState('');
  const [balance, setBalance] = useState<'spendable' | 'savings'>('spendable');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  // held across retries: the callable is idempotent per requestId, so reusing
  // it makes a retry safe while a fresh one would pay twice
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function pay() {
    let minor: number;
    try {
      minor = parseAmountInput(amount, currency);
    } catch {
      setError(t('payouts.badAmount'));
      return;
    }
    // the server re-checks inside its transaction; this only saves a round
    // trip and says what is wrong before asking
    if (minor > (balance === 'spendable' ? kid.spendableBalance : kid.savingsBalance)) {
      setError(t('payouts.insufficient'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await callables(fb).recordPayout({
        familyId, kidId: kid.id, balance, amount: minor, note, requestId,
      });
      setAmount('');
      setNote('');
      setRequestId(crypto.randomUUID()); // only after a confirmed success
    } catch (err) {
      setError(t(callableErrorKey(err, { 'failed-precondition': 'payouts.insufficient' })));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card label={kid.name}>
      <h2>{kid.name}</h2>
      <p>
        {t('money.spendable')}: <Money amount={kid.spendableBalance} />
        {' · '}
        {t('money.savings')}: <Money amount={kid.savingsBalance} />
      </p>
      {error && <ErrorBanner message={error} />}

      <label htmlFor={`from-${kid.id}`}>{t('payouts.from')}</label>
      <select
        id={`from-${kid.id}`} value={balance}
        onChange={(e) => setBalance(e.target.value as 'spendable' | 'savings')}
      >
        <option value="spendable">{t('money.spendable')}</option>
        <option value="savings">{t('money.savings')}</option>
      </select>

      <label htmlFor={`amount-${kid.id}`}>{t('payouts.amount')}</label>
      <input
        id={`amount-${kid.id}`} inputMode="decimal" value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />

      <label htmlFor={`note-${kid.id}`}>{t('payouts.note')}</label>
      <input
        id={`note-${kid.id}`} value={note} maxLength={500}
        onChange={(e) => setNote(e.target.value)}
      />

      <Button disabled={busy} onClick={pay}>{t('payouts.submit')}</Button>

    </Card>
  );
}
