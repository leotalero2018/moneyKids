import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { formatMinor } from '@money-kids/shared';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useDoc } from '../../hooks/useDoc.js';
import { useKidSession } from '../../kid/KidSessionContext.js';
import { callables } from '../../lib/callables.js';
import { sendInvoice, updateDraft } from '../../lib/kidInvoice.js';
import { useNarration, useVoice } from '../../voice/VoiceContext.js';
import { InvoiceVoice } from './InvoiceVoice.js';
import { Pig } from '../../components/Pig.js';
import { VoiceNotePlayer } from '../../components/VoiceNotePlayer.js';
import { Button } from '../../components/Button.js';
import { Card } from '../../components/Card.js';
import { Celebrate } from '../../components/Celebrate.js';
import { markCelebrated } from '../../kid/useApprovalCelebration.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { Money } from '../../components/Money.js';
import { Spinner } from '../../components/Spinner.js';
import type { InvoiceDoc } from '../../lib/invoiceActions.js';
import styles from './NewInvoice.module.css';

const UNSENT = ['draft', 'returned', 'countered'];

export function InvoiceNegotiation() {
  const { t } = useTranslation();
  const { invoiceId } = useParams();
  const fb = useFirebase();
  const { say } = useVoice();
  const { familyId, kidId, family, status, ageMode } = useKidSession();
  const invoice = useDoc<InvoiceDoc>(
    familyId && invoiceId ? `families/${familyId}/invoices/${invoiceId}` : null,
  );
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [celebrated, setCelebrated] = useState(false);

  const data = invoice.data;
  const loadedId = data?.id;

  // A parent voice reply is the screen's line: the reply itself auto-plays
  // (5-8, once per device) and the pig's "you have a message" is registered
  // for tap-to-replay only, so the two never talk over each other. Without a
  // reply the status line is narrated automatically in 5-8.
  const replyPath = data && (data.status === 'returned' || data.status === 'countered')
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

  useEffect(() => { if (data) setText(data.description); }, [loadedId]);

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

  if (status !== 'ready' || !familyId || !family || invoice.loading) {
    return <div className={styles.screen}><Spinner /></div>;
  }
  if (invoice.error || !data) return <div className={styles.screen}><ErrorBanner /></div>;

  const counter = data.counterOffer;

  return (
    <div className={styles.screen}>
      <h1>{t('kidNegotiation.title')}</h1>
      {error && <ErrorBanner message={error} />}
      {data.status === 'approved' && !celebrated && (
        <Celebrate
          net={data.netAmount ?? data.approvedAmount ?? 0}
          savings={data.netAmount === undefined ? 0 : (data.deductions ?? [])
            .filter((d) => d.destination === 'savings')
            .reduce((sum, d) => sum + d.amount, 0)}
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

          <InvoiceVoice
            familyId={familyId} kidId={data.kidId} invoiceId={data.id} onBusyChange={setVoiceBusy}
          />

          <label htmlFor="neg-text">{t('kidNegotiation.explain')}</label>
          <textarea
            id="neg-text" value={text} maxLength={1000}
            onChange={(e) => setText(e.target.value)}
          />
          <Button
            variant="secondary" disabled={busy || voiceBusy}
            onClick={() => run(async () => {
              // save the better explanation first, then resend at the SAME
              // price: the point of countering back is the argument, not a
              // silent discount
              await updateDraft(fb, {
                familyId, invoiceId: data.id, status: data.status,
                fields: { description: text.trim() },
              });
              await sendInvoice(fb, {
                familyId,
                invoice: { ...data, description: text.trim() },
              });
              void say('sent');
            })}
          >
            {t('kidNegotiation.resend')}
          </Button>
        </>
      )}
    </div>
  );
}
