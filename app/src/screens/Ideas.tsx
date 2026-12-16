import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, query } from 'firebase/firestore';
import { minorDigits } from '@money-kids/shared';
import { db } from '../firebase.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { callables } from '../lib/callables.js';
import { ideaErrorKey, requestsQuery, type ActivityRequestDoc } from '../lib/ideas.js';
import { parseAmountInput } from '../lib/amountInput.js';
import { displayName } from '../lib/kidName.js';
import { ACTIVITY_ICONS, ICON_EMOJI, type ActivityIconId } from '../lib/activityIcons.js';
import type { Pillar } from '../lib/catalog.js';
import { ActivityIcon } from '../components/ActivityIcon.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { MoneyInput } from '../components/MoneyInput.js';
import { Money } from '../components/Money.js';
import { Spinner } from '../components/Spinner.js';
import kidsStyles from './Kids.module.css';
import styles from './Ideas.module.css';

const PILLARS: Pillar[] = ['learn', 'courage', 'ideas', 'help'];

interface Kid { id: string; name: string }

interface Form {
  title: string; description: string; category: Pillar; icon: ActivityIconId; price: string;
}

type Edits = { title?: string; description?: string; category?: Pillar; icon?: ActivityIconId; price?: number };

/**
 * The kids' "✨ Más ideas" requests, for a parent to adjust and decide. The
 * form shows the family's language; an edited text goes to both languages
 * (server side), so only what the parent actually changed is sent.
 */
export function Ideas() {
  const { t } = useTranslation();
  const fb = useFirebase();
  const { familyId, family } = useSession();
  const pending = useCollection<ActivityRequestDoc>(familyId ? requestsQuery.pending(db, familyId) : null);
  const decided = useCollection<ActivityRequestDoc>(familyId ? requestsQuery.decided(db, familyId) : null);
  const kids = useCollection<Kid>(familyId ? query(collection(db, `families/${familyId}/kids`)) : null);
  // an approved request shows its activity's real title, edits included
  const activities = useCollection<{ id: string; titleEs: string; titleEn: string }>(
    familyId ? query(collection(db, `families/${familyId}/activities`)) : null,
  );
  // what the parent typed, per request; untouched requests show the idea as is
  const [forms, setForms] = useState<Record<string, Form>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  // one decision per card at a time: Aprobar and Rechazar both lock while
  // either is in flight, or the second would come back "already decided"
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  // prices are scaled by the family currency: nothing may render before it loads
  if (!familyId || !family || pending.loading) {
    return <div className={kidsStyles.screen}><Spinner /></div>;
  }
  const isEs = family.language !== 'en';
  const currency = family.currency;
  const scale = 10 ** minorDigits(currency);

  const kidName = (kidId: string) => {
    const kid = kids.docs.find((k) => k.id === kidId);
    return kid ? displayName(kid.name) : '';
  };
  const titleOf = (r: ActivityRequestDoc) => (isEs ? r.idea.titleEs : r.idea.titleEn);
  const descriptionOf = (r: ActivityRequestDoc) => (isEs ? r.idea.descriptionEs : r.idea.descriptionEn);
  const pastTitle = (r: ActivityRequestDoc) => {
    const act = r.activityId ? activities.docs.find((a) => a.id === r.activityId) : undefined;
    // a deleted activity falls back to the idea as the kid asked for it
    return act ? (isEs ? act.titleEs : act.titleEn) : titleOf(r);
  };
  const formOf = (r: ActivityRequestDoc): Form => forms[r.id] ?? {
    title: titleOf(r), description: descriptionOf(r),
    category: r.idea.category, icon: r.idea.icon,
    // shown in major units, the way a parent types a price on Activities
    price: String(r.idea.suggestedPrice / scale),
  };
  const edit = (r: ActivityRequestDoc, patch: Partial<Form>) =>
    setForms((prev) => ({ ...prev, [r.id]: { ...formOf(r), ...patch } }));
  const setError = (id: string, message: string | null) => setErrors((prev) => {
    const next = { ...prev };
    if (message) next[id] = message; else delete next[id];
    return next;
  });

  /** Only the fields the parent changed; null (with the card's error set) if the form is not valid. */
  function editsFor(r: ActivityRequestDoc): Edits | null {
    const form = formOf(r);
    const title = form.title.trim();
    const description = form.description.trim();
    if (title.length === 0) { setError(r.id, t('activities.titleRequired')); return null; }
    if (title.length > 80) { setError(r.id, t('activities.tooLong')); return null; }
    if (description.length === 0) { setError(r.id, t('ideas.parent.descriptionRequired')); return null; }
    if (description.length > 500) { setError(r.id, t('activities.descriptionTooLong')); return null; }
    let price: number;
    try {
      // minor units, exactly as the Activities form parses a price
      price = parseAmountInput(form.price, currency);
    } catch {
      setError(r.id, t('activities.badPrice'));
      return null;
    }
    const edits: Edits = {};
    if (title !== titleOf(r).trim()) edits.title = title;
    if (description !== descriptionOf(r).trim()) edits.description = description;
    if (form.category !== r.idea.category) edits.category = form.category;
    if (form.icon !== r.idea.icon) edits.icon = form.icon;
    if (price !== r.idea.suggestedPrice) edits.price = price;
    return edits;
  }

  async function decide(r: ActivityRequestDoc, decision: 'approve' | 'decline') {
    if (busy[r.id]) return;
    setDone(null);
    let edits: Edits | undefined;
    if (decision === 'approve') {
      const made = editsFor(r);
      if (!made) return;
      if (Object.keys(made).length > 0) edits = made;
    }
    setError(r.id, null);
    const title = decision === 'approve' ? formOf(r).title.trim() : titleOf(r);
    setBusy((prev) => ({ ...prev, [r.id]: true }));
    try {
      await callables(fb).decideActivityRequest({
        familyId: familyId!, requestId: r.id, decision, ...(edits ? { edits } : {}),
      });
    } catch (err) {
      const key = ideaErrorKey(err);
      // the kid's wording ("another grown-up decided your idea") reads oddly
      // to a parent: theirs says the other adult got there first
      setError(r.id, t(key === 'ideas.errors.alreadyDecided' ? 'ideas.parent.alreadyDecided' : key));
      return;
    } finally {
      setBusy((prev) => { const next = { ...prev }; delete next[r.id]; return next; });
    }
    setForms((prev) => { const next = { ...prev }; delete next[r.id]; return next; });
    setDone(t(decision === 'approve' ? 'ideas.parent.approved' : 'ideas.parent.declined', { title }));
  }

  return (
    <div className={kidsStyles.screen}>
      <h1>{t('ideas.parent.title')}</h1>
      {pending.error && <ErrorBanner />}
      {done && <p role="status" className={styles.done}>{done}</p>}
      {pending.docs.length === 0 ? (
        <p>{t('ideas.parent.empty')}</p>
      ) : (
        <p>{t('ideas.parent.intro')}</p>
      )}

      {pending.docs.map((r) => {
        const form = formOf(r);
        const id = (field: string) => `idea-${field}-${r.id}`;
        return (
          <Card key={r.id} label={titleOf(r)}>
            <p className={styles.asked}>{t('ideas.parent.asked', { kid: kidName(r.kidId) })}</p>
            <h2 className={styles.idea}>
              <ActivityIcon icon={r.idea.icon} category={r.idea.category} /> {titleOf(r)}
              {' · '}<Money amount={r.idea.suggestedPrice} />
            </h2>
            <label htmlFor={id('title')}>{t('activities.titleField')}</label>
            <input id={id('title')} value={form.title} onChange={(e) => edit(r, { title: e.target.value })} />
            <label htmlFor={id('desc')}>{t('activities.description')}</label>
            <textarea
              id={id('desc')} rows={3} className={styles.text} value={form.description}
              onChange={(e) => edit(r, { description: e.target.value })}
            />
            <label htmlFor={id('price')}>{t('activities.price')}</label>
            <MoneyInput
              id={id('price')} value={form.price} currency={currency}
              onChange={(text) => edit(r, { price: text })}
            />
            <label htmlFor={id('cat')}>{t('activities.category')}</label>
            <select
              id={id('cat')} value={form.category}
              onChange={(e) => edit(r, { category: e.target.value as Pillar })}
            >
              {PILLARS.map((p) => <option key={p} value={p}>{t(`activities.pillars.${p}`)}</option>)}
            </select>
            <div role="radiogroup" aria-label={t('activities.icon')} className={kidsStyles.iconPicker}>
              {ACTIVITY_ICONS.map((icon) => (
                <label key={icon} className={kidsStyles.iconOption}>
                  <input
                    type="radio" name={id('icon')} value={icon}
                    aria-label={t(`activities.icons.${icon}`)}
                    checked={form.icon === icon}
                    onChange={() => edit(r, { icon })}
                  />
                  <span aria-hidden="true">{ICON_EMOJI[icon]}</span>
                </label>
              ))}
            </div>
            {errors[r.id] && <ErrorBanner message={errors[r.id]} />}
            <div className={styles.actions}>
              <Button disabled={busy[r.id]} onClick={() => decide(r, 'approve')}>{t('ideas.parent.approve')}</Button>
              <Button variant="secondary" disabled={busy[r.id]} onClick={() => decide(r, 'decline')}>
                {t('ideas.parent.decline')}
              </Button>
            </div>
          </Card>
        );
      })}

      {decided.error && <ErrorBanner />}
      {decided.docs.length > 0 && (
        <section>
          <h2 id="ideas-history">{t('ideas.parent.history')}</h2>
          <ul aria-labelledby="ideas-history">
            {decided.docs.map((r) => (
              <li key={r.id} className={styles.past}>
                <ActivityIcon icon={r.idea.icon} category={r.idea.category} />
                <span className={styles.pastBody}>
                  <strong>{pastTitle(r)}</strong>
                  <small>{kidName(r.kidId)}</small>
                </span>
                <span className={r.status === 'approved' ? styles.yes : styles.no}>
                  {t(r.status === 'approved' ? 'ideas.parent.statusApproved' : 'ideas.parent.statusDeclined')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
