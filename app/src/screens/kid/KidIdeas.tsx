import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IDEA_TOPIC_MAX, PILLARS, type ActivityIdea, type Pillar } from '@money-kids/shared';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { callables } from '../../lib/callables.js';
import { trackAction } from '../../lib/actionLoader.js';
import { ICON_EMOJI, PILLAR_ICON } from '../../lib/activityIcons.js';
import { ideaErrorKey, requestsQuery, type ActivityRequestDoc } from '../../lib/ideas.js';
import { Button } from '../../components/Button.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Money } from '../../components/Money.js';
import { PillarIcon } from '../../components/PillarIcon.js';
import { Spinner } from '../../components/Spinner.js';
import { spokenActivity } from '../../components/ActivityOption.js';
import styles from './KidIdeas.module.css';

type Status = ActivityRequestDoc['status'];

interface Result {
  searchId: string;
  ideas: ActivityIdea[];
  reason?: 'off' | 'limit' | 'unavailable' | 'topic';
}

/** ✨ Más ideas: the kid finds new activities and asks a parent for them. */
export function KidIdeas() {
  const { familyId, kidId, status } = useKidSession();
  if (status !== 'ready' || !familyId || !kidId) return <div className={styles.screen}><Spinner /></div>;
  return <Ideas familyId={familyId} kidId={kidId} />;
}

function Ideas({ familyId, kidId }: { familyId: string; kidId: string }) {
  const { t, i18n } = useTranslation();
  const fb = useFirebase();
  const isEn = i18n.language.startsWith('en');
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState<Pillar | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [searching, setSearching] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  // asked on this screen, before the request list's snapshot catches up
  const [asked, setAsked] = useState<Set<string>>(new Set());
  // ideas the server says were already asked for or decided: no button
  const [taken, setTaken] = useState<Set<string>>(new Set());
  // a refused request's reason, shown in the card that was tapped
  const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // a new search while a request is on its way would swap the card it belongs to
  const busy = searching || asking !== null;

  const requests = useCollection<ActivityRequestDoc>(requestsQuery.forKid(fb.db, familyId, kidId));
  const statusOf = new Map<string, Status>(requests.docs.map((r) => [r.id, r.status]));

  const title = (idea: ActivityIdea) => (isEn ? idea.titleEn : idea.titleEs);
  const description = (idea: ActivityIdea) => (isEn ? idea.descriptionEn : idea.descriptionEs);
  const emoji = (idea: ActivityIdea) => ICON_EMOJI[idea.icon] ?? ICON_EMOJI[PILLAR_ICON[idea.category]];

  async function search(pillar: Pillar | null) {
    if (busy) return;
    setCategory(pillar);
    setError(null);
    setCardError(null);
    setSearching(true);
    const trimmed = topic.trim();
    try {
      const { data } = await trackAction(callables(fb).searchIdeas({
        familyId, category: pillar, lang: isEn ? 'en' : 'es', ...(trimmed ? { topic: trimmed } : {}),
      }));
      setResult({ searchId: data.searchId, ideas: data.ideas, reason: data.reason });
    } catch (err) {
      setError(t(ideaErrorKey(err)));
    } finally {
      setSearching(false);
    }
  }

  async function ask(searchId: string, index: number) {
    if (asking !== null || searching) return;
    const id = `${searchId}_${index}`;
    setCardError(null);
    setAsking(index);
    try {
      const { data } = await trackAction(callables(fb).requestActivity({ familyId, searchId, index }));
      setAsked((prev) => new Set(prev).add(data.requestId));
    } catch (err) {
      const key = ideaErrorKey(err);
      if (key === 'ideas.errors.alreadyRequested' || key === 'ideas.errors.alreadyPending'
          || key === 'ideas.errors.alreadyDecided') {
        setTaken((prev) => new Set(prev).add(id));
      }
      setCardError({ id, message: t(key) });
    } finally {
      setAsking(null);
    }
  }

  const statusLine = (s: Status) => (
    s === 'approved'
      ? <Link to="/kid" className={styles.approved}>{t('ideas.kid.approved')}</Link>
      : <p className={s === 'pending' ? styles.pending : styles.declined}>{t(`ideas.kid.${s}`)}</p>
  );

  // with no cards the starter note would point at nothing: say why instead
  const noteFor = (r: Result): string | null => {
    if (r.reason === 'topic') return t('ideas.kid.topic');
    if (r.reason === 'limit') return t('ideas.kid.limit');
    if (r.ideas.length === 0) return t(r.reason === 'unavailable' ? 'ideas.kid.unavailable' : 'ideas.kid.empty');
    return r.reason === 'off' || r.reason === 'unavailable' ? t('ideas.kid.starter') : null;
  };
  const note = result ? noteFor(result) : null;

  return (
    <div className={styles.screen}>
      <h1><span aria-hidden="true">✨ </span>{t('ideas.kid.title')}</h1>
      <p>{t('ideas.kid.intro')}</p>

      {/* the youngest pick by picture: no typing needed */}
      <div className={styles.pillarTiles}>
        {PILLARS.map((pillar) => (
          <button
            key={pillar} type="button" disabled={busy}
            className={`${styles.pillarTile} ${styles[`pillar_${pillar}`]}`}
            onClick={() => { void search(pillar); }}
          >
            <span className={styles.pillarPic}><PillarIcon pillar={pillar} /></span>
            <span>{t(`activities.pillars.${pillar}`)}</span>
          </button>
        ))}
      </div>

      <form
        className={styles.topicRow}
        onSubmit={(e) => { e.preventDefault(); void search(category); }}
      >
        <label className={styles.topicLabel}>
          {t('ideas.kid.topicLabel')}
          {/* the phone keyboard's own mic dictates into it */}
          <input
            type="text" value={topic} maxLength={IDEA_TOPIC_MAX} enterKeyHint="search"
            placeholder={t('ideas.kid.topicPlaceholder')}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={busy}>{t('ideas.kid.search')}</Button>
      </form>

      {error && <ErrorBanner message={error} />}

      {result && (
        <section className={styles.results}>
          {note && <p role="status" className={styles.note}>{note}</p>}
          <ul className={styles.cards}>
            {result.ideas.map((idea, index) => {
              const id = `${result.searchId}_${index}`;
              const s = statusOf.get(id) ?? (asked.has(id) ? 'pending' : null);
              return (
                <li key={id} data-testid="idea" className={styles.card}>
                  <span aria-hidden="true" className={styles.pic}>{emoji(idea)}</span>
                  <div className={styles.words}>
                    <h3 className={styles.title}>{title(idea)}</h3>
                    <p className={styles.description}>{description(idea)}</p>
                    <p className={styles.price}>~<Money amount={idea.suggestedPrice} /></p>
                    {s ? statusLine(s) : taken.has(id) ? null : (
                      <Button
                        disabled={asking !== null}
                        data-speak={`${spokenActivity(title(idea), description(idea))} ${t('ideas.kid.request')}`}
                        onClick={() => { void ask(result.searchId, index); }}
                      >
                        {t('ideas.kid.request')}
                      </Button>
                    )}
                    {cardError?.id === id && <ErrorBanner message={cardError.message} />}
                  </div>
                </li>
              );
            })}
          </ul>
          <Button variant="secondary" disabled={busy} onClick={() => { void search(category); }}>
            {t('ideas.kid.more')}
          </Button>
        </section>
      )}

      {(requests.docs.length > 0 || requests.error) && (
        <section aria-labelledby="my-requests" className={styles.mine}>
          <h2 id="my-requests">{t('ideas.kid.myRequests')}</h2>
          {requests.error && <ErrorBanner />}
          <ul className={styles.cards}>
            {requests.docs.map((r) => (
              <li key={r.id} className={styles.card}>
                <span aria-hidden="true" className={styles.pic}>{emoji(r.idea)}</span>
                <div className={styles.words}>
                  <h3 className={styles.title}>{title(r.idea)}</h3>
                  {statusLine(r.status)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
