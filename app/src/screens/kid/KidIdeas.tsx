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
  const [error, setError] = useState<string | null>(null);

  const requests = useCollection<ActivityRequestDoc>(requestsQuery.forKid(fb.db, familyId, kidId));
  const statusOf = new Map<string, Status>(requests.docs.map((r) => [r.id, r.status]));

  const title = (idea: ActivityIdea) => (isEn ? idea.titleEn : idea.titleEs);
  const description = (idea: ActivityIdea) => (isEn ? idea.descriptionEn : idea.descriptionEs);
  const emoji = (idea: ActivityIdea) => ICON_EMOJI[idea.icon] ?? ICON_EMOJI[PILLAR_ICON[idea.category]];

  async function search(pillar: Pillar | null) {
    if (searching) return;
    setCategory(pillar);
    setError(null);
    setSearching(true);
    const trimmed = topic.trim();
    try {
      const { data } = await trackAction(callables(fb).searchIdeas({
        familyId, category: pillar, lang: isEn ? 'en' : 'es', ...(trimmed ? { topic: trimmed } : {}),
      }));
      setResult({ searchId: data.searchId, ideas: data.ideas, reason: data.reason });
    } catch (err) {
      console.warn('searchIdeas failed:', err);
      setError(t('common.error'));
    } finally {
      setSearching(false);
    }
  }

  async function ask(searchId: string, index: number) {
    if (asking !== null) return;
    setError(null);
    setAsking(index);
    try {
      const { data } = await trackAction(callables(fb).requestActivity({ familyId, searchId, index }));
      setAsked((prev) => new Set(prev).add(data.requestId));
    } catch (err) {
      setError(t(ideaErrorKey(err)));
    } finally {
      setAsking(null);
    }
  }

  const statusLine = (s: Status) => (
    s === 'approved'
      ? <Link to="/kid" className={styles.approved}>{t('ideas.kid.approved')}</Link>
      : <p className={s === 'pending' ? styles.pending : styles.declined}>{t(`ideas.kid.${s}`)}</p>
  );

  const note = result?.reason === 'limit' ? t('ideas.kid.limit')
    : result?.reason === 'topic' ? t('ideas.kid.topic')
      : result?.reason === 'off' || result?.reason === 'unavailable' ? t('ideas.kid.starter')
        : null;

  return (
    <div className={styles.screen}>
      <h1><span aria-hidden="true">✨ </span>{t('ideas.kid.title')}</h1>
      <p>{t('ideas.kid.intro')}</p>

      {/* the youngest pick by picture: no typing needed */}
      <div className={styles.pillarTiles}>
        {PILLARS.map((pillar) => (
          <button
            key={pillar} type="button" disabled={searching}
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
        <Button type="submit" disabled={searching}>{t('ideas.kid.search')}</Button>
      </form>

      {error && <ErrorBanner message={error} />}

      {result && (
        <section className={styles.results}>
          {note && <p role="status" className={styles.note}>{note}</p>}
          {result.ideas.length === 0 && result.reason !== 'topic' && (
            <p role="status" className={styles.note}>{t('ideas.kid.empty')}</p>
          )}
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
                    {s ? statusLine(s) : (
                      <Button
                        disabled={asking !== null}
                        data-speak={`${spokenActivity(title(idea), description(idea))} ${t('ideas.kid.request')}`}
                        onClick={() => { void ask(result.searchId, index); }}
                      >
                        {t('ideas.kid.request')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Button variant="secondary" disabled={searching} onClick={() => { void search(category); }}>
            {t('ideas.kid.more')}
          </Button>
        </section>
      )}

      {requests.docs.length > 0 && (
        <section aria-labelledby="my-requests" className={styles.mine}>
          <h2 id="my-requests">{t('ideas.kid.myRequests')}</h2>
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
