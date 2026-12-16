import { useState } from 'react';
import { trackAction } from '../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { collection, doc, query, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { callables } from '../lib/callables.js';
import { callableErrorKey } from '../lib/callableErrors.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Money } from '../components/Money.js';
import { Spinner } from '../components/Spinner.js';
import styles from './Kids.module.css';

import { avatarEmoji } from '../lib/avatars.js';
import { HelperFlagBadge, HelperSwitch } from '../helper/HelperSwitch.js';
import { IdeasSwitch } from '../ideas/IdeasSwitch.js';

interface Kid {
  avatar?: string | null;
  id: string;
  name: string;
  birthYear: number;
  ageModeOverride?: '5-8' | '8-12' | '12-16' | null;
  deductionsEnabled: boolean;
  spendableBalance: number;
  savingsBalance: number;
  helperEnabled?: boolean;
  helperConsent?: { byUid: string; textVersion: number } | null;
  ideasEnabled?: boolean;
  ideasConsent?: { byUid: string; textVersion: number } | null;
}

export function Kids() {
  const { t } = useTranslation();
  const fb = useFirebase();
  const { familyId } = useSession();
  const kids = useCollection<Kid>(familyId ? query(collection(db, `families/${familyId}/kids`)) : null);
  const [name, setName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [codes, setCodes] = useState<Record<string, string>>({});
  // the add form and each kid card show their own error, next to the button
  // that caused it, rather than one banner above everything
  const [error, setError] = useState<string | null>(null);
  const [kidErrors, setKidErrors] = useState<Record<string, string>>({});
  const setKidError = (kidId: string, message: string | null) => setKidErrors((prev) => {
    const next = { ...prev };
    if (message) next[kidId] = message; else delete next[kidId];
    return next;
  });

  // Ages 3 to 18, newest first. Only the year is stored (it picks the age
  // mode), so each choice says the age the kid turns this year: that is exact
  // from a year alone, where "is 7" would be wrong before their birthday.
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 16 }, (_, i) => thisYear - 3 - i);

  async function addKid() {
    const year = Number(birthYear);
    if (name.trim() === '' || !years.includes(year)) {
      setError(t('kids.invalidYear'));
      return;
    }
    setError(null);
    try {
      // balances must be exactly 0 on create — the rules reject anything else
      await setDoc(doc(collection(db, `families/${familyId}/kids`)), {
        name: name.trim(), birthYear: year, deductionsEnabled: false,
        spendableBalance: 0, savingsBalance: 0,
      });
    } catch (err) {
      setError(t(callableErrorKey(err)));
      return;
    }
    setName('');
    setBirthYear('');
  }

  async function showCode(kidId: string) {
    setKidError(kidId, null);
    try {
      const { data } = await callables(fb).createJoinCode({ familyId: familyId!, kidId });
      setCodes((prev) => ({ ...prev, [kidId]: data.code }));
    } catch (err) {
      setKidError(kidId, t(callableErrorKey(err)));
    }
  }

  async function revoke(kidId: string) {
    setKidError(kidId, null);
    // hide the code FIRST, before the round trip: a code that is being
    // revoked must not stay on screen inviting someone to type it, and on a
    // slow connection that window is seconds long
    setCodes((prev) => {
      const next = { ...prev };
      delete next[kidId];
      return next;
    });
    try {
      await callables(fb).revokeKidAccess({ familyId: familyId!, kidId });
    } catch (err) {
      setKidError(kidId, t(callableErrorKey(err)));
    }
  }

  return (
    <div className={styles.screen}>
      <h1>{t('kids.title')}</h1>

      <Card label={t('kids.add')}>
        {error && <ErrorBanner message={error} />}
        <label htmlFor="kid-name">{t('kids.name')}</label>
        <input id="kid-name" value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="kid-year">{t('kids.birthYear')}</label>
        <select id="kid-year" value={birthYear} onChange={(e) => setBirthYear(e.target.value)}>
          <option value="" disabled>{t('kids.yearPrompt')}</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {t('kids.yearOption', { year: y, age: thisYear - y })}
            </option>
          ))}
        </select>
        <Button onClick={addKid}>{t('kids.add')}</Button>
      </Card>

      {kids.loading && <Spinner />}
      {kids.docs.map((kid) => (
        <Card key={kid.id} label={kid.name}>
          <h2>{avatarEmoji(kid.avatar) && <span aria-hidden="true">{avatarEmoji(kid.avatar)} </span>}{kid.name}{' '}<HelperFlagBadge familyId={familyId!} kidId={kid.id} /></h2>
          <p>
            {t('money.spendable')}: <Money amount={kid.spendableBalance} />
            {' · '}
            {t('money.savings')}: <Money amount={kid.savingsBalance} />
          </p>
          <label>
            <input
              type="checkbox" checked={kid.deductionsEnabled}
              onChange={(e) => void trackAction(updateDoc(doc(db, `families/${familyId}/kids/${kid.id}`), {
                deductionsEnabled: e.target.checked,
              }))}
            />
            {t('kids.deductions')}
          </label>
          <HelperSwitch familyId={familyId!} kid={kid} />
          <IdeasSwitch familyId={familyId!} kid={kid} />
          <label htmlFor={`mode-${kid.id}`}>{t('kids.ageMode')}</label>
          <select
            id={`mode-${kid.id}`}
            value={kid.ageModeOverride ?? ''}
            onChange={(e) => void trackAction(updateDoc(doc(db, `families/${familyId}/kids/${kid.id}`), {
              // '' means "follow the birth year", stored as null so the field
              // is present and explicit rather than absent and ambiguous
              ageModeOverride: e.target.value === '' ? null : e.target.value,
            }))}
          >
            <option value="">{t('kids.ageModeAuto')}</option>
            <option value="5-8">5–8</option>
            <option value="8-12">8–12</option>
            <option value="12-16">12–16</option>
          </select>
          {kidErrors[kid.id] && <ErrorBanner message={kidErrors[kid.id]} />}
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => showCode(kid.id)}>{t('kids.code')}</Button>
            <Button variant="danger" onClick={() => revoke(kid.id)}>{t('kids.revoke')}</Button>
          </div>
          {codes[kid.id] && (
            <p>
              <code data-testid="join-code">{codes[kid.id]}</code>
              <br />
              <small>{t('kids.codeHelp')}</small>
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}
