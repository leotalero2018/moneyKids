import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFirebase } from '../../firebase/FirebaseContext.js';
import { useDoc } from '../../hooks/useDoc.js';
import { attachVoiceNote } from '../../lib/voiceNotes.js';
import { Button } from '../../components/Button.js';
import { ErrorBanner } from '../../components/ErrorBanner.js';
import { VoiceNotePlayer } from '../../components/VoiceNotePlayer.js';
import { VoiceRecorder } from '../../components/VoiceRecorder.js';

/**
 * The kid's one voice note on an invoice: record, or hear it and redo.
 * A failed upload keeps the recording in memory behind a retry button; it is
 * deliberately not persisted across a reload (spec).
 */
export function InvoiceVoice({ familyId, kidId, invoiceId, onPresentChange }: {
  familyId: string; kidId: string; invoiceId: string;
  onPresentChange?: (present: boolean) => void;
}) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const invoice = useDoc<{ voicePath?: string | null }>(`families/${familyId}/invoices/${invoiceId}`);
  const voicePath = invoice.data?.voicePath ?? null;
  const [redoing, setRedoing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Blob | null>(null);

  useEffect(() => { onPresentChange?.(voicePath !== null); }, [voicePath, onPresentChange]);

  async function upload(blob: Blob) {
    setBusy(true);
    setFailed(null);
    try {
      await attachVoiceNote(fb, {
        familyId, kidId, invoiceId, blob, field: 'voicePath', previous: voicePath,
      });
      setRedoing(false);
    } catch {
      setFailed(blob);
    } finally {
      setBusy(false);
    }
  }

  const showRecorder = voicePath === null || redoing;
  return (
    <section aria-label={t('voice.title')}>
      <h2>{t('voice.title')}</h2>
      {failed && (
        <>
          <ErrorBanner message={t('voice.failed')} />
          <Button disabled={busy} onClick={() => void upload(failed)}>🔁 {t('voice.retry')}</Button>
        </>
      )}
      {voicePath !== null && !redoing && (
        <>
          <VoiceNotePlayer path={voicePath} />
          <button
            type="button" aria-label={t('voice.redo')} disabled={busy}
            onClick={() => setRedoing(true)}
          >↺</button>
        </>
      )}
      {showRecorder && !failed && (
        <>
          <VoiceRecorder disabled={busy} onRecorded={(b) => void upload(b)} />
          {redoing && (
            <button type="button" aria-label={t('voice.cancel')} onClick={() => setRedoing(false)}>✕</button>
          )}
        </>
      )}
    </section>
  );
}
