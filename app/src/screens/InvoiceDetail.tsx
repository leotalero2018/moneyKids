import { useEffect, useRef, useState } from 'react';
import { useBusy } from '../lib/actionLoader.js';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { collection, orderBy, query, type Timestamp } from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { parseMajor } from '@money-kids/shared';
import { db, storage } from '../firebase.js';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { useDoc } from '../hooks/useDoc.js';
import { useCollection } from '../hooks/useCollection.js';
import { useSession } from '../session/SessionContext.js';
import { callables } from '../lib/callables.js';
import { counterInvoice, returnInvoice, type InvoiceDoc } from '../lib/invoiceActions.js';
import { attachVoiceNote } from '../lib/voiceNotes.js';
import { VoiceNotePlayer } from '../components/VoiceNotePlayer.js';
import { VoiceRecorder } from '../components/VoiceRecorder.js';
import { Button } from '../components/Button.js';
import { Card } from '../components/Card.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Money } from '../components/Money.js';
import { ShareInvoice } from '../components/ShareInvoice.js';
import { Spinner } from '../components/Spinner.js';
import { MoneyInput } from '../components/MoneyInput.js';
import { HelperInvoiceCard } from '../helper/HelperConversations.js';
import { avatarEmoji } from '../lib/avatars.js';
import { displayName } from '../lib/kidName.js';
import styles from './InvoiceDetail.module.css';

interface EventDoc {
  id: string;
  from: string;
  to: string;
  actorUid: string;
  note?: string;
  requestedAmount?: number;
  at?: Timestamp | null;
}

export function InvoiceDetail() {
  const { t } = useTranslation();
  const { invoiceId } = useParams();
  const fb = useFirebase();
  const { familyId, family } = useSession();
  const invoice = useDoc<InvoiceDoc>(
    familyId && invoiceId ? `families/${familyId}/invoices/${invoiceId}` : null,
  );
  const events = useCollection<EventDoc>(
    familyId && invoiceId
      ? query(collection(db, `families/${familyId}/invoices/${invoiceId}/events`), orderBy('at', 'asc'))
      : null,
  );
  const kid = useDoc<{ name: string; avatar?: string | null }>(
    familyId && invoice.data?.kidId ? `families/${familyId}/kids/${invoice.data.kidId}` : null,
  );
  const [note, setNote] = useState('');
  const [counterText, setCounterText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useBusy();
  // the reply recording lives in memory until the transition succeeds, and
  // stays there if its upload then fails so retry needs no re-recording
  const [reply, setReply] = useState<Blob | null>(null);
  const [replyFailed, setReplyFailed] = useState(false);
  const [uploading, setUploading] = useBusy();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // the form is gone once the invoice leaves `sent`, so a reply upload still
  // running must not be lost to a reload or tab close unnoticed
  useEffect(() => {
    if (!uploading) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [uploading]);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);

  const data = invoice.data;
  const photoPaths = data?.photoPaths;

  useEffect(() => {
    if (!photoPaths?.length) {
      setPhotoUrls([]);
      return;
    }
    let live = true;
    void Promise.all(photoPaths.map((p) => getDownloadURL(ref(storage, p)).catch(() => null)))
      .then((urls) => {
        if (live) setPhotoUrls(urls.filter((u): u is string => u !== null));
      });
    return () => { live = false; };
  }, [photoPaths]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message || t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  // upload strictly after the transition: a `sent` invoice is not
  // Storage-writable, and the invoice stays returned/countered either way
  async function uploadReply(
    blob: Blob, kidId: string, id: string, eventCount: number, previous?: string | null,
  ) {
    if (!familyId) return;
    setUploading(true);
    setReplyFailed(false);
    try {
      await attachVoiceNote(fb, {
        familyId, kidId, invoiceId: id, blob, field: 'parentVoicePath', previous, eventCount,
      });
      if (mounted.current) setReply(null);
    } catch {
      if (mounted.current) setReplyFailed(true);
    } finally {
      if (mounted.current) setUploading(false);
    }
  }

  async function transition(action: () => Promise<unknown>) {
    if (!data) return;
    const blob = reply;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message || t('common.error'));
      if (mounted.current) setBusy(false);
      return;
    }
    if (mounted.current) setBusy(false);
    // the transition just bumped eventCount by exactly one (returnInvoice and
    // the counter both write eventCount + 1), and `data` is the pre-transition
    // snapshot; the retry button below uses the live doc instead
    if (blob) await uploadReply(blob, data.kidId, data.id, data.eventCount + 1, data.parentVoicePath);
  }

  if (invoice.loading || !family || !familyId) {
    return <div className={styles.screen}><Spinner /></div>;
  }
  if (invoice.error || !data) return <div className={styles.screen}><ErrorBanner /></div>;

  const isPending = data.status === 'sent';
  const kidName = kid.data ? displayName(kid.data.name) : '';
  const kidPic = avatarEmoji(kid.data?.avatar);
  const hasEvidence = photoPaths?.length || data.voicePath;
  const when = (at?: Timestamp | null) => at
    ? at.toDate().toLocaleString(family.language === 'en' ? 'en-US' : 'es-CO',
      { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : '';
  // the event log speaks the family's language, not the state machine's
  const describe = (event: EventDoc) => {
    switch (event.to) {
      case 'sent': return t('review.events.sent', { name: kidName || t('kidProfiles.unnamed') });
      case 'returned': return t('review.events.returned');
      case 'countered': return t('review.events.countered');
      case 'approved': return t('review.events.approved');
      // the kid took back an invoice sent by mistake
      case 'draft': return t('review.events.draft', { name: kidName || t('kidProfiles.unnamed') });
      default: return event.to;
    }
  };

  return (
    <div className={styles.screen}>
      <Link to="/" className={styles.back}>⬅️ {t('review.back')}</Link>
      <p className={styles.who} data-testid="review-kid">
        {kidPic && <span aria-hidden="true" className={styles.whoPic}>{kidPic}</span>}
        {kidName}
      </p>
      <h1>{data.description}</h1>
      <p className={styles.amount}>
        {t('inbox.requested')}: <Money amount={data.requestedAmount} />
      </p>
      {error && <ErrorBanner message={error} />}

      {/* what the kid sent comes first: it is what the decision rests on */}
      <Card label={t('review.evidence')}>
        <h2>{t('review.evidence')}</h2>
        {!hasEvidence && <p className={styles.muted}>{t('review.noEvidence')}</p>}
        {photoPaths?.length ? (
          <div className={styles.photos}>
            {photoUrls.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                <img src={url} alt={t('review.photoN', { n: i + 1 })} />
              </a>
            ))}
            {photoUrls.length < photoPaths.length && <Spinner />}
          </div>
        ) : null}
        {data.voicePath && (
          <section aria-label={t('review.voiceNote')}>
            <h3 className={styles.sub}>{t('review.voiceNote')}</h3>
            <VoiceNotePlayer path={data.voicePath} />
          </section>
        )}
      </Card>

      <HelperInvoiceCard familyId={familyId!} invoiceId={data.id} />

      {uploading && <p role="status">{t('review.voiceReplyUploading')}</p>}

      {replyFailed && reply && (
        <>
          <ErrorBanner message={t('review.voiceReplyFailed')} />
          <Button disabled={uploading} onClick={() => uploadReply(reply, data.kidId, data.id, data.eventCount, data.parentVoicePath)}>
            {t('review.voiceReplyRetry')}
          </Button>
        </>
      )}

      {data.status === 'approved' && data.deductions && (
        <Card label={t('review.gross')}>
          <p>{t('review.gross')}: <Money amount={data.approvedAmount ?? 0} /></p>
          <ul>
            {data.deductions.map((line) => (
              <li key={line.nameEn}>
                {family.language === 'en' ? line.nameEn : line.nameEs}
                {' −'}<Money amount={line.amount} />
              </li>
            ))}
          </ul>
          <p><strong>{t('review.net')}: <Money amount={data.netAmount ?? 0} /></strong></p>
        </Card>
      )}

      {isPending && (
        <ShareInvoice
          invoiceId={data.id} kidName={kidName} title={data.description} amount={data.requestedAmount}
        />
      )}

      {isPending && (
        <Card label={t('review.reply')}>
          <h2>{t('review.reply')}</h2>
          <div className={styles.field}>
            <label htmlFor="review-note">{t('review.note')}</label>
            <small className={styles.muted}>{t('review.noteHint')}</small>
            <textarea
              id="review-note" value={note} maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <section className={styles.field} aria-label={t('review.voiceReply')}>
            <p className={styles.sub}>{t('review.voiceReply')}</p>
            {reply ? (
              <>
                <p>{t('review.voiceReplyReady')}</p>
                <Button variant="secondary" disabled={busy} onClick={() => setReply(null)}>
                  {t('review.voiceReplyDiscard')}
                </Button>
              </>
            ) : (
              <VoiceRecorder silent disabled={busy} onRecorded={setReply} />
            )}
          </section>

          <div className={styles.actions}>
            <Button
              disabled={busy}
              onClick={() => run(() => {
                // a reply only goes with return or counter
                setReply(null);
                return callables(fb).approveInvoice({ familyId, invoiceId: data.id, note });
              })}
            >
              {t('review.approve')}
            </Button>
            <Button
              variant="secondary" disabled={busy}
              onClick={() => transition(() => returnInvoice(fb, familyId, data, note))}
            >
              {t('review.return')}
            </Button>
          </div>

          <div className={styles.counter}>
            <label htmlFor="counter-amount">{t('review.counterAmount')}</label>
            <MoneyInput id="counter-amount" value={counterText} onChange={setCounterText} currency={family.currency} />
            <Button
              variant="secondary" disabled={busy}
              onClick={() => transition(async () => {
                let minor: number;
                try {
                  minor = parseMajor(counterText.replace(/[^\d.,]/g, ''), family.currency);
                } catch {
                  throw new Error(t('review.badAmount'));
                }
                await counterInvoice(fb, familyId, data, minor, note);
              })}
            >
              {t('review.counter')}
            </Button>
          </div>
        </Card>
      )}

      <Card label={t('inbox.history')}>
        <h2>{t('inbox.history')}</h2>
        <ol className={styles.history}>
          {events.docs.map((event) => (
            <li key={event.id}>
              {event.at && <span className={styles.muted}>{when(event.at)} · </span>}
              {describe(event)}
              {event.requestedAmount !== undefined && <> · <Money amount={event.requestedAmount} /></>}
              {event.note ? <> — “{event.note}”</> : null}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
