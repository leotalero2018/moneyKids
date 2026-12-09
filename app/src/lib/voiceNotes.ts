import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import { doc, updateDoc } from 'firebase/firestore';
import type { FirebaseBundle } from '../firebase.js';

export const MAX_VOICE_SECONDS = 30;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024; // the Storage rule's audio cap

// audio/mp4 first: it plays everywhere, including iOS Safari, which cannot
// play webm. Chrome/Firefox record webm, so those follow.
const PREFERRED = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];

export function pickRecordingMimeType(isSupported: (t: string) => boolean): string | null {
  return PREFERRED.find((t) => isSupported(t)) ?? null;
}

export function extensionFor(mime: string): 'm4a' | 'webm' | 'ogg' {
  const base = mime.split(';')[0]!.trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a' || base === 'audio/aac') return 'm4a';
  if (base === 'audio/ogg') return 'ogg';
  return 'webm';
}

/**
 * Uploads a voice note and records its path on the invoice, replacing any
 * previous one. Same shape as uploadInvoicePhoto: the object is deleted again
 * if the field write fails, so nothing is left unreferenced.
 */
export async function attachVoiceNote(fb: FirebaseBundle, args: {
  familyId: string; kidId: string; invoiceId: string; blob: Blob;
  field: 'voicePath' | 'parentVoicePath'; previous?: string | null;
  /** the invoice's eventCount right now; recorded with parentVoicePath only */
  eventCount?: number;
}): Promise<string> {
  // checked before any upload: Storage would refuse these anyway, but only
  // after the kid has waited for the transfer
  if (args.field === 'parentVoicePath' && !Number.isInteger(args.eventCount)) {
    throw new Error('a parent reply needs the invoice eventCount');
  }
  if (!args.blob.type.startsWith('audio/')) throw new Error('only audio can be attached');
  if (args.blob.size > MAX_VOICE_BYTES) throw new Error('that voice note is too large');

  const name = args.field === 'voicePath' ? 'voice' : 'reply';
  const path = `families/${args.familyId}/kids/${args.kidId}/invoices/${args.invoiceId}`
    + `/${name}-${crypto.randomUUID()}.${extensionFor(args.blob.type)}`;
  await uploadBytes(ref(fb.storage, path), args.blob, { contentType: args.blob.type });
  try {
    await updateDoc(doc(fb.db, `families/${args.familyId}/invoices/${args.invoiceId}`), {
      [args.field]: path,
      ...(args.field === 'parentVoicePath' ? { parentVoiceEvent: args.eventCount } : {}),
    });
  } catch (e) {
    await deleteObject(ref(fb.storage, path)).catch(() => undefined);
    throw e;
  }
  if (args.previous && args.previous !== path) {
    await deleteObject(ref(fb.storage, args.previous)).catch(() => undefined);
  }
  return path;
}

/** Detach first, then delete: a leftover file is invisible, a dangling path is a gap. */
export async function removeVoiceNote(fb: FirebaseBundle, args: {
  familyId: string; invoiceId: string; path: string;
}): Promise<void> {
  await updateDoc(doc(fb.db, `families/${args.familyId}/invoices/${args.invoiceId}`), {
    voicePath: null,
  });
  await deleteObject(ref(fb.storage, args.path)).catch(() => undefined);
}
