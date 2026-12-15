import { HelperButton } from '../../helper/HelperButton.js';
import { useEffect, useState } from 'react';
import { useBusy } from '../../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatMinor } from '@money-kids/shared';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useDoc } from '../../hooks/useDoc.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { callables } from '../../lib/callables.js';
import { deleteInvoice, sendInvoice, takeBackInvoice, updateDraft } from '../../lib/kidInvoice.js';
import { useNarration, useVoice } from '../../voice/VoiceContext.js';
import { InvoiceVoice } from './InvoiceVoice.js';
import { InvoicePhotos } from './InvoicePhotos.js';
import { Pig } from '../../components/Pig.js';
import { VoiceNotePlayer } from '../../components/VoiceNotePlayer.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Celebrate } from '../../components/Celebrate.js';
import { approvalTotals, markCelebrated, wasCelebrated } from '../../kid/useApprovalCelebration.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Money } from '../../components/Money.js';
import { Spinner } from '../../components/Spinner.js';
import { ActivityIcon } from '../../components/ActivityIcon.js';
import type { InvoiceDoc } from '../../lib/invoiceActions.js';
import { STATUS_ICON, invoiceTitle, type ActivityRef } from '../../lib/kidInvoiceView.js';
import { PILLARS } from '../../lib/catalog.js';
import { JUST_SENT, useFromMap } from '../../map/fromMap.js';
import styles from './NewInvoice.module.css';

const UNSENT = ['draft', 'returned', 'countered'];

export function InvoiceNegotiation() {
  const { t, i18n } = useTranslation();
  const { invoiceId } = useParams();
  const fb = useFirebase();
  const { say } = useVoice();
  const { familyId, kidId, family, status, ageMode } = useKidSession();
  const invoice = useDoc<InvoiceDoc>(
    familyId && invoiceId ? `families/${familyId}/invoices/${invoiceId}` : null,
  );
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // set before a delete starts: the local delete lands before the server
  // confirms it, and a missing invoice must read as "on its way", not an error
  const [deleting, setDeleting] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const navigate = useNavigate();
  const fromMap = useFromMap();
  const back = fromMap ? '/kid/map' : '/kid/invoices';
  // an invoice already celebrated on this device is just shown, not celebrated again
  const [celebrated, setCelebrated] = useState(
    () => !!(familyId && kidId && invoiceId && wasCelebrated(familyId, kidId, invoiceId)),
  );

  const data = invoice.data;
  const loadedId = data?.id;
  // a sent invoice can be taken back only while the parent has never answered
  // it: its latest event is the kid's own send straight from draft (the rules
  // check the same thing)
  const latestEvent = useDoc<{ from: string }>(
    familyId && data?.status === 'sent' && data.eventCount > 0
      ? `families/${familyId}/invoices/${data.id}/events/e${data.eventCount}`
      : null,
  );
  const canTakeBack = data?.status === 'sent' && latestEvent.data?.from === 'draft';
  const canDelete = canTakeBack || data?.status === 'draft';
  const activity = useDoc<ActivityRef>(
    familyId && data?.activityId ? `families/${familyId}/activities/${data.activityId}` : null,
  );

  // A parent voice reply is the screen's line, but only while it answers the
  // current round (a later resend and text-only return leaves it stale): the reply itself auto-plays
  // (5-8, once per device) and the pig's "you have a message" is registered
  // for tap-to-replay only, so the two never talk over each other. Without a
  // reply the status line is narrated automatically in 5-8.
  const replyPath = data && (data.status === 'returned' || data.status === 'countered')
    && data.parentVoiceEvent === data.eventCount
    ? data.parentVoicePath ?? null : null;
  const young = ageMode === '5-8';
  const open = data?.status === 'returned' || data?.status === 'countered';
  // an empty clip registers no line (draft/approved/sent have nothing to say here)
  const replay = useNarration(
    !open ? '' : replyPath ? 'parent_message' : data.status,
    { auto: young && open && !replyPath },
  );

  // opening an approved invoice here is its celebration: home must not repeat it
  const approvedId = data?.status === 'approved' ? data.id : null;
  useEffect(() => {
    if (approvedId && familyId && kidId) markCelebrated(familyId, kidId, [approvedId]);
  }, [approvedId, familyId, kidId]);

  // a draft made by tapping a pillar carries only the pillar's name, which is
  // not an explanation: the box starts empty rather than saying "Aprender"
  useEffect(() => {
    if (!data) return;
    const pillarNames = PILLARS.flatMap((p) => ['es', 'en'].map((lng) => t(`activities.pillars.${p}`, { lng })));
    setText(pillarNames.includes(data.description) ? '' : data.description);
  }, [loadedId]);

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

  if (status !== 'ready' || !familyId || !family || invoice.loading || (deleting && !invoice.data)) {
    return <div className={styles.screen}><Spinner /></div>;
  }
  if (invoice.error || !data) return <div className={styles.screen}><ErrorBanner /></div>;

  const counter = data.counterOffer;
  const title = invoiceTitle(data, activity.data, i18n.language === 'es');
  const pillar = activity.data?.category ?? data.category ?? null;
  // what the kid typed; an emptied box keeps the stored words rather than
  // sending a blank description
  const explanation = text.trim() || data.description;
  // the same rule as the new-invoice screen: at 5-8 the photo or the voice note
  // is the evidence, so without one there is nothing for a parent to review
  const canSend = !young || (data.photoPaths?.length ?? 0) > 0 || !!data.voicePath;

  return (
    <div className={styles.screen}>
      <Link to={back} className={styles.backLink}>
        <span aria-hidden="true">⬅️</span> {t(fromMap ? 'kidNav.map' : 'kidNav.invoices')}
      </Link>
      <h1>{t('kidNegotiation.title')}</h1>
      {error && <ErrorBanner message={error} />}
      {data.status === 'approved' && !celebrated && (
        <Celebrate
          {...approvalTotals([data])}
          currency={family.currency}
          onDone={() => setCelebrated(true)}
        />
      )}

      {replyPath && (
        <section aria-label={t('kidNegotiation.parentMessage')}>
          <Pig mood="talking" size={96} label={t('kidNegotiation.parentMessage')} onTap={replay} />
          <VoiceNotePlayer
            path={replyPath}
            autoPlayKey={young ? `${data.id}:${replyPath}` : undefined}
          />
        </section>
      )}

      <Card label={t('kidNegotiation.title')}>
        <p className={styles.invoiceStatus}>
          <span aria-hidden="true">{STATUS_ICON[data.status]}</span>{' '}
          {t(`kidInvoices.statuses.${data.status}`)}
        </p>
        <p className={`${styles.activityHead} ${styles.plain}`}>
          {pillar && <ActivityIcon icon={activity.data?.icon} category={pillar} size="lg" />}
          <span className={styles.activityTitle}>{title}</span>
        </p>
        <p data-testid="asked">
          {t('kidNegotiation.asked')}: <Money amount={data.requestedAmount} />
        </p>
        {counter && (
          <>
            <p data-testid="offered">
              {t('kidNegotiation.offered')}: <Money amount={counter.amount} />
            </p>
            {counter.note ? <p>{counter.note}</p> : null}
          </>
        )}
      </Card>

      {open && data.activityId && <HelperButton activityId={data.activityId} />}

      {canTakeBack && (
        <>
          <p>{t('kidNegotiation.takeBackHint')}</p>
          <Button
            variant="secondary" disabled={busy}
            onClick={() => run(() => takeBackInvoice(fb, { familyId, invoice: data }))}
          >
            <span aria-hidden="true">✏️</span> {t('kidNegotiation.takeBack')}
          </Button>
        </>
      )}

      {/* draft and returned both need edit-and-send; only countered offers
          an amount to accept */}
      {UNSENT.includes(data.status) && (
        <>
          {data.status === 'countered' && counter && (
            <Button
              disabled={busy || voiceBusy}
              onClick={() => run(() => callables(fb).acceptCounterOffer({
                familyId, invoiceId: data.id,
              }))}
            >
              {t('kidNegotiation.accept', {
                amount: formatMinor(
                  counter.amount, family.currency,
                  family.language === 'es' ? 'es-CO' : 'en-US',
                ),
              })}
            </Button>
          )}

          <InvoicePhotos
            familyId={familyId} kidId={data.kidId} invoiceId={data.id} onBusyChange={setPhotoBusy}
          />

          <InvoiceVoice
            familyId={familyId} kidId={data.kidId} invoiceId={data.id} onBusyChange={setVoiceBusy}
          />

          <label htmlFor="neg-text">{t('kidNegotiation.explain')}</label>
          <textarea
            id="neg-text" value={text} maxLength={1000} placeholder={t('kidNew.whatHint')}
            onChange={(e) => setText(e.target.value)}
          />
          {!canSend && <p role="status">{t('kidNew.needPhoto')}</p>}
          <Button
            variant="secondary" disabled={busy || voiceBusy || !canSend}
            onClick={() => run(async () => {
              // save the better explanation first, then resend at the SAME
              // price: the point of countering back is the argument, not a
              // silent discount
              await updateDraft(fb, {
                familyId, invoiceId: data.id, status: data.status,
                fields: { description: explanation },
              });
              await sendInvoice(fb, {
                familyId,
                invoice: { ...data, description: explanation },
              });
              void say('sent');
              if (fromMap) navigate(back, { state: JUST_SENT, replace: true });
            })}
          >
            {/* a draft has never been sent, so "again" would be wrong */}
            {data.status === 'draft' ? t('kidNew.send') : t('kidNegotiation.resend')}
          </Button>
        </>
      )}

      {canDelete && (confirmingDelete ? (
        <div role="alertdialog" aria-label={t('kidNegotiation.deleteConfirm')}>
          <p>{t('kidNegotiation.deleteConfirm')}</p>
          <Button
            variant="danger" disabled={busy || voiceBusy || photoBusy}
            onClick={() => run(async () => {
              setDeleting(true);
              try {
                await deleteInvoice(fb, { familyId, invoice: data });
              } catch (err) {
                setDeleting(false);
                throw err;
              }
              navigate(back, { replace: true });
            })}
          >
            {t('kidNegotiation.deleteYes')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => setConfirmingDelete(false)}>
            {t('kidNegotiation.deleteNo')}
          </Button>
        </div>
      ) : (
        <Button variant="danger" disabled={busy || voiceBusy || photoBusy} onClick={() => setConfirmingDelete(true)}>
          <span aria-hidden="true">🗑️</span> {t('kidNegotiation.delete')}
        </Button>
      ))}
    </div>
  );
}
