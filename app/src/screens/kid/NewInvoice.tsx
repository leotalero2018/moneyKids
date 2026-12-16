import { useEffect, useState } from 'react';
import { useBusy } from '../../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { minorDigits, parseMajor } from '@money-kids/shared';
import { coinPilesFor } from '../../lib/coinPiles.js';
import { useNarration, useVoice } from '../../voice/VoiceContext.js';
import { amountClips } from '../../voice/amountClips.js';
import { CoinPile } from '../../components/CoinPile.js';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { createDraft, sendInvoice } from '../../lib/kidInvoice.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Money } from '../../components/Money.js';
import { ActivityIcon } from '../../components/ActivityIcon.js';
import { ActivityOption } from '../../components/ActivityOption.js';
import { PictureLabel } from '../../components/PictureLabel.js';
import { READ_FIRST_OFF } from '../../voice/ReadFirst.js';
import { useCollection } from '../../hooks/useCollection.js';
import { PillarIcon } from '../../components/PillarIcon.js';
import { Spinner } from '../../components/Spinner.js';
import { InvoicePhotos } from './InvoicePhotos.js';
import { HelperButton } from '../../helper/HelperButton.js';
import { InvoiceVoice } from './InvoiceVoice.js';
import { PILLARS, type Pillar } from '../../lib/catalog.js';
import type { InvoiceDoc } from '../../lib/invoiceActions.js';
import { JUST_SENT, useFromMap, withFromMap } from '../../map/fromMap.js';
import styles from './NewInvoice.module.css';

const PILES = [
  ['small', 'pile_small'], ['medium', 'pile_medium'], ['big', 'pile_big'],
] as const;

interface ActivityInfo { title: string; icon: string | null; category: Pillar | null; price: number }
interface ActivityDoc {
  id: string; titleEs: string; titleEn: string; category: Pillar; icon?: string | null; suggestedPrice: number;
  descriptionEs?: string; descriptionEn?: string;
}

/**
 * Keyed by the activity, so moving between /kid/new and /kid/new?activity=…
 * (a pillar's activity tile, or the tab bar) starts a fresh builder instead
 * of carrying the last activity's state along.
 */
export function NewInvoice() {
  const [params] = useSearchParams();
  const activityId = params.get('activity');
  return <InvoiceBuilder key={activityId ?? ''} activityId={activityId} />;
}

function InvoiceBuilder({ activityId }: { activityId: string | null }) {
  const { t, i18n } = useTranslation();
  const { say } = useVoice();
  const fb = useFirebase();
  const { familyId, kidId, family, ageMode, status } = useKidSession();
  const navigate = useNavigate();
  const fromMap = useFromMap();

  const [description, setDescription] = useState('');
  const [priceText, setPriceText] = useState('');
  const [category, setCategory] = useState<Pillar | null>(null);
  const [chosenMinor, setChosenMinor] = useState<number | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  // what the tapped activity is, shown above the builder so the kid sees what
  // and how much this invoice is for
  const [activity, setActivity] = useState<ActivityInfo | null>(null);
  // the open-draft lookup is done: the confirm step may show
  const [activityReady, setActivityReady] = useState(false);
  // free-form, 5-8: the kid skipped the pillar's activities ("something else")
  const [freeAmount, setFreeAmount] = useState(false);

  // the one place age mode changes BEHAVIOR rather than tokens: at 5-8 the
  // kid does not type, so the photo carries the evidence and a tapped pillar
  // stands in for words
  const photoFirst = ageMode === '5-8';
  const [photoCount, setPhotoCount] = useState(0);
  // at 5-8 the kid types nothing — the tapped pillar stands in for words — so
  // an invoice with no photo carries neither description nor evidence and is
  // not reviewable. The photo IS the description in this mode, so sending
  // without one is blocked rather than merely discouraged.
  // A voice note alone is enough too: it is the other way a non-reader says
  // what they did.
  const [hasVoice, setHasVoice] = useState(false);
  // an upload in flight must finish before the status leaves draft: Storage
  // and Firestore both refuse writes to a sent invoice
  const [voiceBusy, setVoiceBusy] = useState(false);
  const canSend = !photoFirst || photoCount > 0 || hasVoice;

  const [activityFailed, setActivityFailed] = useState(false);

  // a pillar's activities, so a 5-8 kid says WHAT they did, not just its kind
  const activities = useCollection<ActivityDoc>(
    status === 'ready' && photoFirst && familyId && !activityId
      ? query(collection(fb.db, `families/${familyId}/activities`), where('active', '==', true))
      : null,
  );
  const isEn = i18n.language.startsWith('en');

  // prefill from the activity the kid tapped on the board
  useEffect(() => {
    if (!familyId || !kidId || !activityId || !family) return;
    let live = true;
    void (async () => {
      try {
        const snap = await getDoc(doc(fb.db, `families/${familyId}/activities/${activityId}`));
        if (!live) return;
        if (!snap.exists()) { if (photoFirst) setActivityFailed(true); return; }
        const price = snap.get('suggestedPrice') as number;
        const raw = snap.get('category') as string | undefined;
        // a legacy activity may have no (or an unknown) pillar
        const pillar = (PILLARS as readonly string[]).includes(raw ?? '') ? (raw as Pillar) : null;
        setPriceText(String(price / 10 ** minorDigits(family.currency)));
        setCategory(pillar);
        const title = ((isEn ? snap.get('titleEn') : snap.get('titleEs')) as string | undefined) ?? '';
        setActivity({ title, icon: (snap.get('icon') as string | undefined) ?? null, category: pillar, price });
        if (!photoFirst) { setActivityReady(true); return; }
        // reuse the kid's open draft for this activity rather than piling up
        // empty ones (equality filters only: no index). With none, the kid
        // confirms first: a tile tapped by accident drafts nothing.
        const open = await getDocs(query(
          collection(fb.db, `families/${familyId}/invoices`),
          where('kidId', '==', kidId), where('activityId', '==', activityId),
          where('status', '==', 'draft'),
        ));
        if (!live) return;
        if (!open.empty) {
          const millis = (d: (typeof open.docs)[number]) =>
            (d.get('createdAt') as { toMillis?: () => number } | null)?.toMillis?.() ?? Infinity;
          const latest = [...open.docs].sort((x, y) => millis(y) - millis(x))[0]!;
          setInvoiceId(latest.id);
        }
        setActivityReady(true);
      } catch {
        if (live && photoFirst) setActivityFailed(true);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb.db, familyId, kidId, activityId, family]);

  const piles = family ? coinPilesFor(family) : null;
  const pillarActivities = activities.docs
    .filter((a) => a.category === category)
    .sort((x, y) => x.suggestedPrice - y.suggestedPrice);
  // until the list arrives a pillar's activities are unknown: showing the
  // piles meanwhile would skip asking what the kid did
  const activitiesPending = photoFirst && !activityId && category !== null && activities.loading;
  const step = category === null && !activityId ? 'pillar'
    : !activityId && photoFirst && !freeAmount && pillarActivities.length > 0 ? 'activity'
      : 'price';
  // one hook, the clip follows the step, so the header pig repeats what is on screen
  const pickLine = step === 'price' ? 'new_pick_price' : 'new_pick_activity';
  // after the draft exists the clip follows what the kid has done so far:
  // nothing -> take a photo; a photo -> now record your voice; a voice note
  // -> send it. (A photo alone can already be sent, but the voice is the
  // step still on offer.)
  const draftLine = hasVoice ? 'new_send' : photoCount > 0 ? 'new_record' : 'new_photo';
  useNarration(invoiceId !== null ? draftLine : pickLine, {
    auto: photoFirst && (!activityId || invoiceId !== null),
  });
  const { say: sayOops } = useVoice();
  useEffect(() => { if (activityFailed) void sayOops('oops'); }, [activityFailed, sayOops]);

  function pickPile(minor: number, pileClip: string) {
    setChosenMinor(minor);
    const clips = family ? amountClips(minor, family.currency, i18n.language.startsWith('en') ? 'en' : 'es') : null;
    void say(clips ? [pileClip, ...clips] : pileClip, { fallback: 'cheer_generic' });
  }

  function commit(amount: number, text: string, pillar: Pillar | null): boolean {
    if (!familyId || !kidId) return false;
    setBusy(true);
    try {
      const { id, written } = createDraft(fb, {
        familyId, kidId, activityId: activityId ?? null,
        description: text, requestedAmount: amount, category: pillar,
      });
      // the id is usable at once, so the screen moves on immediately — with
      // no signal the server ack may be minutes away, and the spec promises
      // a kid can draft offline
      setInvoiceId(id);
      void written.catch(() => setError(t('common.error')));
      return true;
    } catch {
      setError(t('common.error'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!familyId || !kidId || !family) return;
    setError(null);
    let amount: number;
    if (photoFirst) {
      if (chosenMinor === null) { setError(t('kidNew.badAmount')); return; }
      amount = chosenMinor;
    } else {
      try {
        amount = parseMajor(priceText.replace(/[^\d.,]/g, ''), family.currency);
      } catch {
        setError(t('kidNew.badAmount'));
        return;
      }
    }
    if (amount <= 0) { setError(t('kidNew.badAmount')); return; }

    const text = photoFirst
      ? (category ? t(`activities.pillars.${category}`) : '')
      : description.trim();
    if (text === '') { setError(t('kidNew.needDescription')); return; }

    commit(amount, text, category);
  }

  if (status !== 'ready' || !familyId || !kidId || !family) {
    return <div className={styles.screen}><Spinner /></div>;
  }

  const backToPillars = (
    <button type="button" className={styles.back} aria-label={t('kidNew.backToPillars')}
      onClick={() => { setCategory(null); setChosenMinor(null); setFreeAmount(false); }}>
      <PictureLabel picture="⬅️" label={t('kidNew.backToPillars')} />
    </button>
  );

  return (
    <div className={styles.screen}>
      <h1>{t('kidNew.title')}</h1>
      {activity && (
        <div className={styles.activityHead} data-testid="activity-head">
          {activity.category && <ActivityIcon icon={activity.icon} category={activity.category} size="lg" />}
          <span className={styles.activityTitle}>{activity.title}</span>
          <span className={styles.activityPrice}><Money amount={activity.price} /></span>
        </div>
      )}
      {error && <ErrorBanner message={error} />}

      {invoiceId === null && photoFirst && activityId ? (
        activityFailed ? (
          <>
            <ErrorBanner message={t('common.error')} />
            <Link to="/kid" className={styles.back} aria-label={t('kidNew.backHome')}>
              <PictureLabel picture="🏠" label={t('kidNew.backHome')} />
            </Link>
          </>
        ) : activity && activityReady ? (
          <Card label={activity.title}>
            <button type="button" className={styles.backLink} onClick={() => navigate(-1)}>
              <span aria-hidden="true">⬅️</span> {t('kidNew.backToPillars')}
            </button>
            {piles && (
              <p className={styles.confirmPile}>
                <CoinPile amount={activity.price} currency={family.currency} unit={piles.small} />
              </p>
            )}
            <HelperButton activityId={activityId} />
            <Button disabled={busy} onClick={() => commit(activity.price, activity.title, activity.category)}>
              {t('kidNew.didIt')}
            </Button>
          </Card>
        ) : <Spinner />
      ) : invoiceId === null ? (
        <Card label={t('kidNew.title')}>
          {photoFirst ? (
            <>
              {activitiesPending ? <Spinner /> : step === 'pillar' ? (
                // the youngest pick by picture: a big icon on a colour of its own, the word under it
                <div className={styles.pillarTiles}>
                  {PILLARS.map((pillar) => (
                    <button
                      key={pillar} type="button" className={`${styles.pillarTile} ${styles[`pillar_${pillar}`]}`}
                      onClick={() => setCategory(pillar)}
                    >
                      <span className={styles.pillarPic}><PillarIcon pillar={pillar} /></span>
                      <span>{t(`activities.pillars.${pillar}`)}</span>
                    </button>
                  ))}
                </div>
              ) : step === 'activity' ? (
                <>
                  {backToPillars}
                  <p>{t('kidNew.pickActivity')}</p>
                  {/* one per row, with words: the voice reads the title and description */}
                  <div className={styles.options}>
                    {pillarActivities.map((a) => (
                      <ActivityOption
                        key={a.id}
                        to={fromMap ? withFromMap(`/kid/new?activity=${a.id}`) : `/kid/new?activity=${a.id}`}
                        title={isEn ? a.titleEn : a.titleEs}
                        description={(isEn ? a.descriptionEn : a.descriptionEs) ?? ''}
                        icon={a.icon} category={a.category} price={a.suggestedPrice}
                      />
                    ))}
                  </div>
                  <Button variant="secondary" onClick={() => setFreeAmount(true)}>
                    <span aria-hidden="true">✨</span> {t('kidNew.other')}
                  </Button>
                </>
              ) : (
                <>
                {!activityId && backToPillars}
                <div className={styles.prices}>
                  {piles && PILES.map(([key, clip]) => (
                    <Button
                      key={key}
                      variant={chosenMinor === piles[key] ? 'primary' : 'secondary'}
                      aria-pressed={chosenMinor === piles[key]}
                      onClick={() => pickPile(piles[key], clip)}
                      // already says its amount and only marks a choice: acts at once
                      {...READ_FIRST_OFF}
                    >
                      <CoinPile amount={piles[key]} currency={family.currency} unit={piles.small} />
                      <Money amount={piles[key]} />
                    </Button>
                  ))}
                </div>
                </>
              )}
            </>
          ) : (
            <>
              {/* the spec's free-form path is "picks category, writes
                  description, sets their own price" — so the picker is here
                  too, not only in the youngest mode. An invoice raised from
                  the board already knows its pillar. */}
              {!activityId && (
                <>
                  <p>{t('kidNew.pickCategory')}</p>
                  <div className={styles.pillars}>
                    {PILLARS.map((pillar) => (
                      <Button
                        key={pillar}
                        variant={category === pillar ? 'primary' : 'secondary'}
                        onClick={() => setCategory(pillar)}
                      >
                        <PillarIcon pillar={pillar} /> {t(`activities.pillars.${pillar}`)}
                      </Button>
                    ))}
                  </div>
                </>
              )}
              <label htmlFor="inv-what">{t('kidNew.what')}</label>
              <small>{t('kidNew.whatHint')}</small>
              <textarea
                id="inv-what" value={description} maxLength={1000}
                onChange={(e) => setDescription(e.target.value)}
              />
              <label htmlFor="inv-price">{t('kidNew.howMuch')}</label>
              <input
                id="inv-price" inputMode="decimal" value={priceText}
                onChange={(e) => setPriceText(e.target.value)}
              />
            </>
          )}
          {(!photoFirst || (step === 'price' && !activityId)) && (
            <Button disabled={busy || (photoFirst && chosenMinor === null)} onClick={save}>
              {/* at 5-8 saving is just the next step toward the photo */}
              {photoFirst ? <>{t('kidNew.next')} <span aria-hidden="true">➡️</span></> : t('kidNew.save')}
            </Button>
          )}
        </Card>
      ) : (
        <>
          <p role="status">{t('kidNew.saved')}</p>
          {activityId && <HelperButton activityId={activityId} />}
          <InvoicePhotos
            familyId={familyId} kidId={kidId} invoiceId={invoiceId}
            onCountChange={setPhotoCount}
          />
          <InvoiceVoice
            familyId={familyId} kidId={kidId} invoiceId={invoiceId}
            onPresentChange={setHasVoice} onBusyChange={setVoiceBusy}
          />
          {!canSend && <p role="status">{t('kidNew.needPhoto')}</p>}
          <Button
            disabled={busy || voiceBusy || !canSend}
            onClick={() => run(async () => {
              // read the invoice back rather than reconstructing it: the send
              // needs the server's eventCount and status, not our guesses
              const snap = await getDoc(doc(fb.db, `families/${familyId}/invoices/${invoiceId}`));
              await sendInvoice(fb, {
                familyId,
                invoice: { id: invoiceId, ...snap.data() } as InvoiceDoc,
              });
              void say('sent');
              if (fromMap) navigate('/kid/map', { state: JUST_SENT, replace: true });
              else navigate('/kid/invoices');
            })}
          >
            {t('kidNew.send')}
          </Button>
        </>
      )}
    </div>
  );
}
