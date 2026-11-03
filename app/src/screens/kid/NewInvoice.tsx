import { useEffect, useRef, useState } from 'react';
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
import { PillarIcon } from '../../components/PillarIcon.js';
import { Spinner } from '../../components/Spinner.js';
import { InvoicePhotos } from './InvoicePhotos.js';
import { InvoiceVoice } from './InvoiceVoice.js';
import type { Pillar } from '../../lib/catalog.js';
import type { InvoiceDoc } from '../../lib/invoiceActions.js';
import styles from './NewInvoice.module.css';

const PILLARS: Pillar[] = ['learn', 'courage', 'ideas', 'help'];
const PILES = [
  ['small', 'pile_small'], ['medium', 'pile_medium'], ['big', 'pile_big'],
] as const;

export function NewInvoice() {
  const { t, i18n } = useTranslation();
  const { say } = useVoice();
  const fb = useFirebase();
  const { familyId, kidId, family, ageMode, status } = useKidSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const activityId = params.get('activity');

  const [description, setDescription] = useState('');
  const [priceText, setPriceText] = useState('');
  const [category, setCategory] = useState<Pillar | null>(null);
  const [chosenMinor, setChosenMinor] = useState<number | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoDrafted = useRef(false);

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
        const pillar = (PILLARS as string[]).includes(raw ?? '') ? (raw as Pillar) : null;
        setPriceText(String(price / 10 ** minorDigits(family.currency)));
        setCategory(pillar);
        // at 5-8 the activity already says what and how much, so there is
        // nothing left to ask: the draft is made as soon as it is known
        if (!photoFirst || autoDrafted.current) return;
        // reuse the kid's open draft for this activity rather than piling up
        // empty ones on every tile visit (equality filters only: no index)
        const open = await getDocs(query(
          collection(fb.db, `families/${familyId}/invoices`),
          where('kidId', '==', kidId), where('activityId', '==', activityId),
          where('status', '==', 'draft'),
        ));
        if (!live || autoDrafted.current) return;
        autoDrafted.current = true;
        if (!open.empty) {
          const millis = (d: (typeof open.docs)[number]) =>
            (d.get('createdAt') as { toMillis?: () => number } | null)?.toMillis?.() ?? Infinity;
          const latest = [...open.docs].sort((x, y) => millis(y) - millis(x))[0]!;
          setInvoiceId(latest.id);
          return;
        }
        const title = (i18n.language.startsWith('en') ? snap.get('titleEn') : snap.get('titleEs')) as string | undefined;
        const text = pillar ? t(`activities.pillars.${pillar}`) : (title ?? '');
        if (!commit(price, text, pillar)) autoDrafted.current = false;
      } catch {
        if (live && photoFirst) setActivityFailed(true);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fb.db, familyId, kidId, activityId, family]);

  const piles = family ? coinPilesFor(family) : null;
  const step = category === null && !activityId ? 'pillar' : 'price';
  // one hook, the clip follows the step, so the header pig repeats what is on screen
  const pickLine = step === 'pillar' ? 'new_pick_activity' : 'new_pick_price';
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

  return (
    <div className={styles.screen}>
      <h1>{t('kidNew.title')}</h1>
      {error && <ErrorBanner message={error} />}

      {invoiceId === null && photoFirst && activityId ? (
        activityFailed ? (
          <>
            <ErrorBanner message={t('common.error')} />
            <Link to="/kid" className={styles.back} aria-label={t('kidNew.backHome')}>🏠</Link>
          </>
        ) : <Spinner />
      ) : invoiceId === null ? (
        <Card label={t('kidNew.title')}>
          {photoFirst ? (
            <>
              {step === 'pillar' ? (
                <div className={styles.pillars}>
                  {PILLARS.map((pillar) => (
                    <Button key={pillar} variant="secondary" onClick={() => setCategory(pillar)}>
                      <PillarIcon pillar={pillar} /> {t(`activities.pillars.${pillar}`)}
                    </Button>
                  ))}
                </div>
              ) : (
                <>
                {!activityId && (
                  <button type="button" className={styles.back} aria-label={t('kidNew.backToPillars')}
                    onClick={() => { setCategory(null); setChosenMinor(null); }}>⬅️</button>
                )}
                <div className={styles.prices}>
                  {piles && PILES.map(([key, clip]) => (
                    <Button
                      key={key}
                      variant={chosenMinor === piles[key] ? 'primary' : 'secondary'}
                      onClick={() => pickPile(piles[key], clip)}
                    >
                      <CoinPile amount={piles[key]} currency={family.currency} />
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
            <Button disabled={busy} onClick={save}>{t('kidNew.save')}</Button>
          )}
        </Card>
      ) : (
        <>
          <p role="status">{t('kidNew.saved')}</p>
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
              navigate('/kid/invoices');
            })}
          >
            {t('kidNew.send')}
          </Button>
        </>
      )}
    </div>
  );
}
