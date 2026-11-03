import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { collection, orderBy, query } from 'firebase/firestore';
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
import { Spinner } from '../components/Spinner.js';
import styles from './InvoiceDetail.module.css';

interface EventDoc {
  id: string;
  from: string;
  to: string;
  actorUid: string;
  note?: string;
  requestedAmount?: number;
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
  const [note, setNote] = useState('');
  const [counterText, setCounterText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // the reply recording lives in memory until the transition succeeds, and
  // stays there if its upload then fails so retry needs no re-recording
  const [reply, setReply] = useState<Blob | null>(null);
  const [replyFailed, setReplyFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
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

  return (
    <div className={styles.screen}>
      <h1>{data.description}</h1>
      <p className={styles.amount}>
        {t('inbox.requested')}: <Money amount={data.requestedAmount} />
      </p>
      {error && <ErrorBanner message={error} />}

      {data.voicePath && (
        <section aria-label={t('review.voiceNote')}>
          <h2>{t('review.voiceNote')}</h2>
          <VoiceNotePlayer path={data.voicePath} />
        </section>
      )}

      {uploading && <p role="status">{t('review.voiceReplyUploading')}</p>}

      {replyFailed && reply && (
        <>
          <ErrorBanner message={t('review.voiceReplyFailed')} />
          <Button disabled={uploading} onClick={() => void uploadReply(reply, data.kidId, data.id, data.eventCount, data.parentVoicePath)}>
            {t('review.voiceReplyRetry')}
          </Button>
        </>
      )}

      {photoUrls.length > 0 && (
        <Card label={t('inbox.photos')}>
          <div className={styles.photos}>
            {photoUrls.map((url) => <img key={url} src={url} alt="" />)}
          </div>
        </Card>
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
        <Card label={t('review.approve')}>
          <Button
            disabled={busy}
            onClick={() => run(() => {
              // a reply only goes with return or counter
              setReply(null);
              return callables(fb).approveInvoice({ familyId, invoiceId: data.id });
            })}
          >
            {t('review.approve')}
          </Button>

          <label htmlFor="review-note">{t('review.note')}</label>
          <textarea
            id="review-note" value={note} maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
          <section aria-label={t('review.voiceReply')}>
            <p>{t('review.voiceReply')}</p>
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
          <Button
            variant="secondary" disabled={busy}
            onClick={() => transition(() => returnInvoice(fb, familyId, data, note))}
          >
            {t('review.return')}
          </Button>

          <label htmlFor="counter-amount">{t('review.counterAmount')}</label>
          <input
            id="counter-amount" inputMode="decimal" value={counterText}
            onChange={(e) => setCounterText(e.target.value)}
          />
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
        </Card>
      )}

      <Card label={t('inbox.history')}>
        <h2>{t('inbox.history')}</h2>
        <ol>
          {events.docs.map((event) => (
            <li key={event.id}>
              {event.from} → {event.to}
              {event.requestedAmount !== undefined && <> (<Money amount={event.requestedAmount} />)</>}
              {event.note ? ` — ${event.note}` : ''}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
