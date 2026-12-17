import { useRef, useState } from 'react';
import { trackAction } from '../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { collection, deleteDoc, doc, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { MoneyInput } from '../components/MoneyInput.js';
import { ACTIVITY_ICONS, ICON_EMOJI, PILLAR_ICON, type ActivityIconId } from '../lib/activityIcons.js';
import { seedCatalog, type Pillar } from '../lib/catalog.js';
import { ActivityIcon } from '../components/ActivityIcon.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Money } from '../components/Money.js';
import { PillarIcon } from '../components/PillarIcon.js';
import { Spinner } from '../components/Spinner.js';
import { parseAmountInput } from '../lib/amountInput.js';
import { minorDigits } from '@money-kids/shared';
import { callableErrorKey } from '../lib/callableErrors.js';
import styles from './Kids.module.css';

const PILLARS: Pillar[] = ['learn', 'courage', 'ideas', 'help'];

interface Activity {
  id: string;
  titleEs: string; titleEn: string;
  descriptionEs: string; descriptionEn: string;
  suggestedPrice: number; category: Pillar;
  repeatable: boolean; active: boolean; icon?: string;
}

interface EditForm {
  id: string;
  title: string; description: string; price: string;
  category: Pillar; repeatable: boolean;
}

export function Activities() {
  const { t, i18n } = useTranslation();
  const fb = useFirebase();
  const { familyId, family } = useSession();
  const activities = useCollection<Activity>(
    familyId ? query(collection(db, `families/${familyId}/activities`)) : null,
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState<Pillar>('learn');
  // null until the parent picks one, so the icon keeps following the pillar
  const [pickedIcon, setPickedIcon] = useState<ActivityIconId | null>(null);
  /** counts edits to the new-activity form, to tell whether one came after a save */
  const edits = useRef(0);
  const icon = pickedIcon ?? PILLAR_ICON[category];
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editIcon, setEditIcon] = useState<ActivityIconId>('book');
  const [repeatable, setRepeatable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  // the card being edited, with its form values as typed
  const [editing, setEditing] = useState<EditForm | null>(null);
  // the card asking "delete this?", and per-card errors shown on that card
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  // the create form's own error, shown next to its button: the page-level
  // banner sits above a long list and is off-screen when "Crear" is pressed
  const [createError, setCreateError] = useState<string | null>(null);

  const isEs = i18n.language === 'es';
  // a picture shared with another active activity is allowed, but 5-8 tiles
  // would look identical, so say so (non-blocking)
  const iconOf = (a: Activity): string => (
    a.icon && (ACTIVITY_ICONS as readonly string[]).includes(a.icon) ? a.icon : PILLAR_ICON[a.category]
  );
  const iconTaken = (id: string, exceptId?: string) =>
    activities.docs.some((a) => a.active && a.id !== exceptId && iconOf(a) === id);

  async function create() {
    // the render guard below cannot narrow inside this closure, and a price
    // parsed against an unknown currency is exactly the 100x bug to avoid
    if (!familyId || !family) return;
    setCreated(false);
    if (title.trim().length === 0) {
      setCreateError(t('activities.titleRequired'));
      return;
    }
    if (title.trim().length > 80) {
      setCreateError(t('activities.tooLong'));
      return;
    }
    let minor: number;
    try {
      minor = parseAmountInput(price, family.currency);
    } catch {
      setCreateError(t('activities.badPrice'));
      return;
    }
    setCreateError(null);
    const uid = auth.currentUser!.uid;
    const sentAt = edits.current;
    try {
      await setDoc(doc(collection(db, `families/${familyId}/activities`)), {
        titleEs: title.trim(), titleEn: title.trim(),
        descriptionEs: description.trim(), descriptionEn: description.trim(),
        suggestedPrice: minor, category, icon, repeatable, active: true,
        createdBy: uid, createdAt: serverTimestamp(),
      });
    } catch (err) {
      setCreateError(t(callableErrorKey(err)));
      return;
    }
    // the form just resetting looked like nothing happened
    setCreated(true);
    // the list shows the new activity before the server confirms it, so the
    // parent may already be filling in the next one: never clear the form
    // under their fingers
    if (edits.current !== sentAt) return;
    setTitle('');
    setDescription('');
    setPrice('');
    setPickedIcon(null);
  }

  async function setActive(activity: Activity, active: boolean) {
    // a partial update is fine: the rules see the merged document, and the
    // untouched createdBy/createdAt satisfy their immutability checks
    try {
      await updateDoc(doc(db, `families/${familyId}/activities/${activity.id}`), { active });
    } catch {
      setError(t('common.error'));
    }
  }

  async function saveIcon(activity: Activity) {
    // only `icon` is sent: the rules see the merged doc, so createdBy/createdAt
    // and every other stored field stay exactly as they were
    try {
      await updateDoc(doc(db, `families/${familyId}/activities/${activity.id}`), { icon: editIcon });
      setEditingId(null);
    } catch {
      setError(t('common.error'));
    }
  }

  function startEdit(activity: Activity) {
    setCardErrors((prev) => { const next = { ...prev }; delete next[activity.id]; return next; });
    setEditing({
      id: activity.id,
      title: isEs ? activity.titleEs : activity.titleEn,
      description: isEs ? activity.descriptionEs : activity.descriptionEn,
      // shown in major units, the way the parent typed it on create
      price: String(activity.suggestedPrice / 10 ** minorDigits(family!.currency)),
      category: activity.category,
      repeatable: activity.repeatable,
    });
  }

  async function saveEdit(activity: Activity) {
    if (!editing || !family) return;
    const fail = (key: string) => setCardErrors((prev) => ({ ...prev, [activity.id]: t(key) }));
    const title = editing.title.trim();
    if (title.length === 0) return fail('activities.titleRequired');
    if (title.length > 80) return fail('activities.tooLong');
    if (editing.description.trim().length > 500) return fail('activities.descriptionTooLong');
    let minor: number;
    try {
      minor = parseAmountInput(editing.price, family.currency);
    } catch {
      return fail('activities.badPrice');
    }
    // A parent's own activity has one text in both languages, so both follow
    // the edit. A starter activity is translated: only the language being
    // edited changes, or an edit in Spanish would erase the English.
    const shared = activity.titleEs === activity.titleEn
      && activity.descriptionEs === activity.descriptionEn;
    const text = shared
      ? { titleEs: title, titleEn: title, descriptionEs: editing.description.trim(), descriptionEn: editing.description.trim() }
      : isEs
        ? { titleEs: title, descriptionEs: editing.description.trim() }
        : { titleEn: title, descriptionEn: editing.description.trim() };
    try {
      // a partial update: the rules check the merged document, and the
      // untouched createdBy/createdAt keep attribution immutable
      await updateDoc(doc(db, `families/${familyId}/activities/${activity.id}`), {
        ...text, suggestedPrice: minor, category: editing.category, repeatable: editing.repeatable,
      });
      setEditing(null);
      setCardErrors((prev) => { const next = { ...prev }; delete next[activity.id]; return next; });
    } catch (err) {
      setCardErrors((prev) => ({ ...prev, [activity.id]: t(callableErrorKey(err)) }));
    }
  }

  async function remove(activity: Activity) {
    // Safe for history: an invoice keeps only the activity's id, its own
    // description and amounts, and no invoice screen reads the activity back.
    // "Activa" stays the gentler option, and the confirmation says so.
    setConfirmingDelete(null);
    try {
      await deleteDoc(doc(db, `families/${familyId}/activities/${activity.id}`));
    } catch (err) {
      setCardErrors((prev) => ({ ...prev, [activity.id]: t(callableErrorKey(err)) }));
    }
  }

  // every price on this screen is scaled by the family currency, so nothing
  // may render — let alone be written — before the family has loaded
  if (!familyId || !family) return <div className={styles.screen}><Spinner /></div>;

  return (
    <div className={styles.screen}>
      <h1>{t('activities.title')}</h1>
      {error && <ErrorBanner message={error} />}

      {activities.docs.length === 0 && (
        <Button
          onClick={async () => {
            // awaited, not floating: a rejected seed used to vanish silently
            try {
              await seedCatalog(fb, familyId, family.currency, auth.currentUser!.uid);
            } catch {
              setError(t('common.error'));
            }
          }}
        >
          {t('activities.seed')}
        </Button>
      )}

      <Card label={t('activities.create')}>
        {/* change events bubble here from every field; display: contents keeps
            the card's layout exactly as it was */}
        <div style={{ display: 'contents' }} onChange={() => { edits.current += 1; }}>
        <label htmlFor="act-title">{t('activities.titleField')}</label>
        <input id="act-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="act-desc">{t('activities.description')}</label>
        <input id="act-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        <label htmlFor="act-price">{t('activities.price')}</label>
        <MoneyInput id="act-price" value={price} onChange={setPrice} currency={family.currency} />
        <label htmlFor="act-cat">{t('activities.category')}</label>
        <select
          id="act-cat" value={category}
          onChange={(e) => setCategory(e.target.value as Pillar)}
        >
          {PILLARS.map((p) => <option key={p} value={p}>{t(`activities.pillars.${p}`)}</option>)}
        </select>
        <div role="radiogroup" aria-label={t('activities.icon')} className={styles.iconPicker}>
          {ACTIVITY_ICONS.map((id) => (
            <label key={id} className={styles.iconOption}>
              <input
                type="radio" name="act-icon" value={id}
                aria-label={t(`activities.icons.${id}`)}
                checked={icon === id}
                onChange={() => setPickedIcon(id)}
              />
              <span aria-hidden="true">{ICON_EMOJI[id]}</span>
            </label>
          ))}
        </div>
        {iconTaken(icon) && <p role="note">{t('activities.iconTaken')}</p>}
        <label>
          <input
            type="checkbox" checked={repeatable}
            onChange={(e) => setRepeatable(e.target.checked)}
          />
          {t('activities.repeatable')}
        </label>
        </div>
        {createError && <ErrorBanner message={createError} />}
        {created && <p role="status">{t('activities.created')}</p>}
        <Button onClick={create}>{t('activities.create')}</Button>
      </Card>

      {PILLARS.map((pillar) => {
        const inPillar = activities.docs.filter((a) => a.category === pillar);
        if (inPillar.length === 0) return null;
        return (
          <section key={pillar}>
            <h2><PillarIcon pillar={pillar} /> {t(`activities.pillars.${pillar}`)}</h2>
            {inPillar.map((activity) => (
              <Card key={activity.id} label={isEs ? activity.titleEs : activity.titleEn}>
                <h3>
                  <ActivityIcon icon={activity.icon} category={activity.category} />{' '}
                  {isEs ? activity.titleEs : activity.titleEn}
                </h3>
                <p>{isEs ? activity.descriptionEs : activity.descriptionEn}</p>
                <p><Money amount={activity.suggestedPrice} /></p>
                <label>
                  <input
                    type="checkbox" checked={activity.active}
                    onChange={(e) => void trackAction(setActive(activity, e.target.checked))}
                  />
                  {t('activities.active')}
                </label>
                {editingId === activity.id ? (
                  <>
                    <div role="radiogroup" aria-label={t('activities.icon')} className={styles.iconPicker}>
                      {ACTIVITY_ICONS.map((id) => (
                        <label key={id} className={styles.iconOption}>
                          <input
                            type="radio" name={`icon-${activity.id}`} value={id}
                            aria-label={t(`activities.icons.${id}`)}
                            checked={editIcon === id}
                            onChange={() => setEditIcon(id)}
                          />
                          <span aria-hidden="true">{ICON_EMOJI[id]}</span>
                        </label>
                      ))}
                    </div>
                    {iconTaken(editIcon, activity.id) && <p role="note">{t('activities.iconTaken')}</p>}
                    <Button onClick={() => saveIcon(activity)}>{t('common.save')}</Button>
                    <Button onClick={() => setEditingId(null)}>{t('common.cancel')}</Button>
                  </>
                ) : (
                  <Button
                    onClick={() => {
                      const known = activity.icon && (ACTIVITY_ICONS as readonly string[]).includes(activity.icon);
                      setEditIcon(known ? (activity.icon as ActivityIconId) : PILLAR_ICON[activity.category]);
                      setEditingId(activity.id);
                    }}
                  >
                    {t('activities.changeIcon')}
                  </Button>
                )}
                {editing?.id === activity.id ? (
                  <div role="group" aria-label={t('activities.edit')}>
                    <label htmlFor={`edit-title-${activity.id}`}>{t('activities.titleField')}</label>
                    <input
                      id={`edit-title-${activity.id}`} value={editing.title}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    />
                    <label htmlFor={`edit-desc-${activity.id}`}>{t('activities.description')}</label>
                    <input
                      id={`edit-desc-${activity.id}`} value={editing.description}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    />
                    <label htmlFor={`edit-price-${activity.id}`}>{t('activities.price')}</label>
                    <MoneyInput
                      id={`edit-price-${activity.id}`} value={editing.price} currency={family.currency}
                      onChange={(text) => setEditing({ ...editing, price: text })}
                    />
                    <label htmlFor={`edit-cat-${activity.id}`}>{t('activities.category')}</label>
                    <select
                      id={`edit-cat-${activity.id}`} value={editing.category}
                      onChange={(e) => setEditing({ ...editing, category: e.target.value as Pillar })}
                    >
                      {PILLARS.map((p) => <option key={p} value={p}>{t(`activities.pillars.${p}`)}</option>)}
                    </select>
                    <label>
                      <input
                        type="checkbox" checked={editing.repeatable}
                        onChange={(e) => setEditing({ ...editing, repeatable: e.target.checked })}
                      />
                      {t('activities.repeatable')}
                    </label>
                    {cardErrors[activity.id] && <ErrorBanner message={cardErrors[activity.id]} />}
                    <Button onClick={() => saveEdit(activity)}>{t('common.save')}</Button>
                    <Button variant="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
                  </div>
                ) : (
                  <Button variant="secondary" onClick={() => startEdit(activity)}>{t('activities.edit')}</Button>
                )}
                {editing?.id !== activity.id && cardErrors[activity.id] && (
                  <ErrorBanner message={cardErrors[activity.id]} />
                )}
                {confirmingDelete === activity.id ? (
                  <div role="group" aria-label={t('activities.delete')}>
                    <p>{t('activities.deleteConfirm', { title: isEs ? activity.titleEs : activity.titleEn })}</p>
                    <Button variant="danger" onClick={() => remove(activity)}>
                      {t('activities.deleteYes')}
                    </Button>
                    <Button variant="secondary" onClick={() => setConfirmingDelete(null)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                ) : (
                  <Button variant="danger" onClick={() => setConfirmingDelete(activity.id)}>
                    {t('activities.delete')}
                  </Button>
                )}
              </Card>
            ))}
          </section>
        );
      })}
    </div>
  );
}
