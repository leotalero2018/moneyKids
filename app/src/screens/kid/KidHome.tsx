import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { collection, query, where } from 'firebase/firestore';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useCollection } from '../../hooks/useCollection.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { Card } from '../../components/Card.js';
import { Money } from '../../components/Money.js';
import { ActivityIcon } from '../../components/ActivityIcon.js';
import { ActivityOption } from '../../components/ActivityOption.js';
import { PictureLabel } from '../../components/PictureLabel.js';
import { READ_FIRST_OFF } from '../../voice/ReadFirst.js';
import { Pig } from '../../components/Pig.js';
import { CoinPile } from '../../components/CoinPile.js';
import { useNarration, useVoice } from '../../voice/VoiceContext.js';
import { amountClips } from '../../voice/amountClips.js';
import { Celebrate } from '../../components/Celebrate.js';
import { useApprovalCelebration, type CelebrationInvoice } from '../../kid/useApprovalCelebration.js';
import { usePunishmentNotice } from '../../kid/usePunishmentNotice.js';
import { PunishmentCard } from '../../components/PunishmentCard.js';
import { Spinner } from '../../components/Spinner.js';
import { formatMinor } from '@money-kids/shared';
import { coinPilesFor } from '../../lib/coinPiles.js';
import { greetingName } from '../../lib/kidName.js';
import { avatarEmoji, isSpecialAvatar } from '../../lib/avatars.js';
import { useCurrencyAndLocale } from '../../components/useCurrency.js';
import { offeredActivities, type OfferedActivity } from '../../lib/offered.js';
import styles from './KidHome.module.css';

export function KidHome() {
  const { t, i18n } = useTranslation();
  const { db } = useFirebase();
  const { familyId, kidId, kid, family, ageMode, status } = useKidSession();
  const isEs = i18n.language === 'es';
  const { locale } = useCurrencyAndLocale();

  const { say, replayCurrent } = useVoice();
  const punishment = usePunishmentNotice(familyId, kidId);

  const activities = useCollection<OfferedActivity>(
    familyId
      ? query(collection(db, `families/${familyId}/activities`), where('active', '==', true))
      : null,
  );

  // the kid's own invoices, to hide one-time activities they have already had
  // approved. Reusing the kidId-constrained query needs no extra index, and a
  // kid's invoice list is small; a second (kidId, status) index would buy
  // nothing here. The approval function is still the real guard — this is the
  // courtesy the spec asks for, not an invariant.
  const mine = useCollection<CelebrationInvoice & { activityId: string | null }>(
    familyId && kidId
      ? query(collection(db, `families/${familyId}/invoices`), where('kidId', '==', kidId))
      : null,
    { includeMetadataChanges: true }, // the celebration baseline must come from the server
  );

  const { pending, dismiss } = useApprovalCelebration({
    familyId: familyId ?? '', kidId: kidId ?? '', invoices: mine.docs, loading: mine.loading, fromCache: mine.fromCache,
  });

  // the welcome waits until there is nothing more important to say. One tick
  // late on purpose: a celebration settles one render after its data arrives
  const calm = !mine.loading && !pending && !punishment.loading && !punishment.notice;
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    if (!calm) { setWelcome(false); return; }
    const timer = setTimeout(() => setWelcome(true), 0);
    return () => clearTimeout(timer);
  }, [calm]);
  useNarration('home_welcome', { auto: ageMode === '5-8' && welcome });

  const celebration = pending && (
    <Celebrate
      net={pending.net} savings={pending.savings}
      currency={family?.currency ?? 'COP'} onDone={dismiss}
    />
  );

  // one thing at a time: a celebration first, and only then this
  const showPunishment = punishment.notice !== null && !mine.loading && !pending && status === 'ready' && !!kid;
  const { markShown } = punishment;
  useEffect(() => { if (showPunishment) markShown(); }, [showPunishment, markShown]);
  const punished = showPunishment && punishment.notice && kid && (
    <PunishmentCard
      key={punishment.notice.id}
      entry={punishment.notice} balance={kid.spendableBalance} currency={family?.currency ?? 'COP'}
      autoSpeak={ageMode === '5-8'} onDone={punishment.dismiss}
    />
  );

  if (status !== 'ready' || !kid) return <div className={styles.screen}><Spinner /></div>;

  const offered = offeredActivities(activities.docs, mine.docs);
  const greeting = t('kidHome.greeting', { name: greetingName(kid.name, locale) });
  // the kid's picture, which opens the chooser; a sparkle invites one if unset
  const avatar = avatarEmoji(kid.avatar);
  const heading = (
    <div className={styles.greetRow}>
      <Link to="/kid/avatar" className={[
        styles.avatar, ageMode === '5-8' && styles.avatarWords, isSpecialAvatar(kid.avatar) && 'avatar-earned',
      ].filter(Boolean).join(' ')}
        aria-label={avatar ? t('avatar.change') : t('avatar.pick')}>
        <PictureLabel picture={avatar ?? '✨'} label={avatar ? t('avatar.change') : t('avatar.pick')} />
      </Link>
      <h1>{greeting}</h1>
    </div>
  );

  const title = (a: OfferedActivity) => (isEs ? a.titleEs : a.titleEn);
  // after the list, and so also under the "no activities yet" note; only once
  // a parent has switched AI ideas on for this kid
  const moreIdeas = kid.ideasEnabled === true && (
    <Link to="/kid/ideas" className={styles.moreIdeas} aria-label={t('ideas.kid.title')}>
      {ageMode === '5-8'
        ? <PictureLabel picture="✨" label={t('ideas.kid.title')} />
        : <><span aria-hidden="true">✨ </span>{t('ideas.kid.title')}</>}
    </Link>
  );

  if (ageMode === '5-8') {
    const currency = family?.currency ?? 'COP';
    const sayBalance = () => {
      const clips = amountClips(kid.spendableBalance, currency, isEs ? 'es' : 'en');
      // atomic: a partial number is never spoken
      if (clips) void say(['home_balance_lead', ...clips], { fallback: 'cheer_generic' });
      else void say('cheer_generic');
    };
    return (
      <div className={styles.screen}>
        {celebration}
        {punished}
        <div className={styles.pigTop}>
          <Pig size={96} label={t('voice.pigReplay')} onTap={replayCurrent} />
        </div>
        {heading}
        {/* tapping the card reads the balance aloud: its name says so */}
        <button
          type="button" className={styles.hero} onClick={sayBalance} {...READ_FIRST_OFF}
          aria-label={t('kidHome.balanceLabel', {
            label: t('kidHome.spendable'),
            amount: formatMinor(kid.spendableBalance, currency, locale),
          })}
        >
          <span className={styles.label}>{t('kidHome.spendable')}</span>
          <span className={styles.big} data-testid="spendable"><Money amount={kid.spendableBalance} /></span>
          <CoinPile
            amount={kid.spendableBalance} currency={currency}
            unit={family ? coinPilesFor(family).small : undefined}
          />
          {kid.spendableBalance === 0 && <span className={styles.hint}>{t('kidHome.zeroHint')}</span>}
          <span aria-hidden="true" className={styles.speaker}>🔊</span>
        </button>
        {activities.loading && <Spinner />}
        {!activities.loading && offered.length === 0 && (
          <div className={styles.empty}>
            <Pig mood="thinking" size={64} label={t('kidHome.empty')} />
            <p>{t('kidHome.empty')}</p>
          </div>
        )}
        {/* one per row, with words: the voice reads the title and description */}
        <div className={styles.options}>
          {offered.map((activity) => (
            <ActivityOption
              key={activity.id}
              to={`/kid/new?activity=${activity.id}`}
              title={title(activity)}
              description={isEs ? activity.descriptionEs : activity.descriptionEn}
              icon={activity.icon} category={activity.category} price={activity.suggestedPrice}
            />
          ))}
        </div>
        {moreIdeas}
        <Link to="/kid/new" className={styles.camera} aria-label={t('kidHome.showWhatIDid')}>
          <PictureLabel picture="📷" label={t('kidHome.showWhatIDid')} />
        </Link>
      </div>
    );
  }

  return (
    <div className={ageMode === '12-16' ? `${styles.screen} ${styles.dense}` : styles.screen}>
      {celebration}
      {punished}
      {heading}

      <div className={styles.balances}>
        <p className={styles.label}>
          {ageMode === '8-12' ? t('kidHome.inMyPiggy') : t('kidHome.spendable')}
        </p>
        <p className={styles.big} data-testid="spendable">
          <Money amount={kid.spendableBalance} />
        </p>
        {kid.spendableBalance === 0 && <p className={styles.hint}>{t('kidHome.zeroHint')}</p>}
        {kid.deductionsEnabled && (
          <>
            <p className={styles.label}>{t('kidHome.savings')}</p>
            <p className={styles.medium} data-testid="savings">
              <Money amount={kid.savingsBalance} />
            </p>
          </>
        )}
      </div>

      <h2>{t('kidHome.waysToEarn')}</h2>
      <Link to="/kid/new" className={styles.freeForm}>{t('kidHome.freeForm')}</Link>

      {activities.loading && <Spinner />}
      {!activities.loading && offered.length === 0 && <p>{t('kidHome.empty')}</p>}
      {offered.map((activity) => (
        <Link
          key={activity.id}
          to={`/kid/new?activity=${activity.id}`}
          aria-label={title(activity)}
          className={styles.row}
        >
          <Card label={isEs ? activity.titleEs : activity.titleEn}>
            <h3>
              <ActivityIcon icon={activity.icon} category={activity.category} />
              {' '}
              {isEs ? activity.titleEs : activity.titleEn}
            </h3>
            <p>{isEs ? activity.descriptionEs : activity.descriptionEn}</p>
            <p className={styles.medium}><Money amount={activity.suggestedPrice} /></p>
          </Card>
        </Link>
      ))}
      {moreIdeas}
    </div>
  );
}
