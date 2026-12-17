import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { createJoinCodeCore, mintKidTokenCore, revokeKidAccessCore } from './joinCodes.js';
import { approveInvoiceCore } from './approval.js';
import { acceptCounterOfferCore } from './counterOffer.js';
import { recordPayoutCore } from './payout.js';
import { punishKidCore, undoPunishmentCore } from './punishment.js';
import { setDeductionRulesCore } from './deductionRules.js';
import { createParentInviteCore, acceptParentInviteCore } from './parentInvites.js';
import { startHelperSessionCore } from './helperSession.js';
import { flagFromTurnCore } from './helperFlag.js';
import { mintClientSecret } from './openaiRealtime.js';
import { searchIdeasCore, emulatorIdeasDeps } from './searchIdeas.js';
import { generateIdeas, moderate } from './openaiIdeas.js';
import { requestActivityCore, decideActivityRequestCore } from './activityRequests.js';
import { notifyInvoiceSentCore, type SendPush } from './notifyInvoiceSent.js';
import { notifyActivityRequestCore } from './notifyActivityRequest.js';
import { fcmSender } from './pushSender.js';

initializeApp();

export const createJoinCode = onCall(async (req) =>
  createJoinCodeCore(getFirestore(), req.auth, req.data));

export const mintKidToken = onCall({ invoker: 'public' }, async (req) =>
  mintKidTokenCore(getFirestore(), getAuth(), req.data));

export const revokeKidAccess = onCall(async (req) =>
  revokeKidAccessCore(getFirestore(), getAuth(), req.auth, req.data));

export const approveInvoice = onCall(async (req) =>
  approveInvoiceCore(getFirestore(), req.auth, req.data));

export const acceptCounterOffer = onCall(async (req) =>
  acceptCounterOfferCore(getFirestore(), req.auth, req.data));

export const recordPayout = onCall(async (req) =>
  recordPayoutCore(getFirestore(), req.auth, req.data));

export const punishKid = onCall(async (req) =>
  punishKidCore(getFirestore(), req.auth, req.data));

export const undoPunishment = onCall(async (req) =>
  undoPunishmentCore(getFirestore(), req.auth, req.data));

export const setDeductionRules = onCall(async (req) =>
  setDeductionRulesCore(getFirestore(), req.auth, req.data));

export const createParentInvite = onCall(async (req) =>
  createParentInviteCore(getFirestore(), req.auth, req.data));

export const acceptParentInvite = onCall(async (req) =>
  acceptParentInviteCore(getFirestore(), req.auth, req.data));

const openaiKey = defineSecret('OPENAI_API_KEY');

export const startHelperSession = onCall({ secrets: [openaiKey] }, async (req) =>
  startHelperSessionCore(getFirestore(), req.auth, req.data, {
    now: () => new Date(),
    mint: async (session, ttlSeconds) => {
      // the app and e2e suites run against the emulator and must never reach OpenAI
      if (process.env.FUNCTIONS_EMULATOR === 'true') {
        return { value: 'ek_emulator', expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds };
      }
      return mintClientSecret(openaiKey.value(), session, ttlSeconds);
    },
  }));

// a model call and two moderation calls, each up to 20 s, can pass the 60 s default
export const searchIdeas = onCall({ secrets: [openaiKey], timeoutSeconds: 90 }, async (req) =>
  searchIdeasCore(getFirestore(), req.auth, req.data,
    // the app and e2e suites run against the emulator and must never reach OpenAI
    process.env.FUNCTIONS_EMULATOR === 'true'
      ? emulatorIdeasDeps()
      : {
        now: () => new Date(),
        generate: (input) => generateIdeas(openaiKey.value(), input),
        moderate: (texts) => moderate(openaiKey.value(), texts),
      }));

export const requestActivity = onCall(async (req) =>
  requestActivityCore(getFirestore(), req.auth, req.data, () => new Date()));

export const decideActivityRequest = onCall(async (req) =>
  decideActivityRequestCore(getFirestore(), req.auth, req.data));

export const onHelperTurn = onDocumentCreated(
  'families/{familyId}/helperSessions/{sessionId}/turns/{turnId}',
  async (e) => {
    const turn = e.data?.data();
    if (!turn) return;
    await flagFromTurnCore(getFirestore(), e.params.familyId, e.params.sessionId, {
      who: String(turn.who ?? ''),
      text: String(turn.text ?? ''),
    });
  });

// retry: a phone that could not be told is tried again, for up to an hour
export const onInvoiceEvent = onDocumentCreated(
  { document: 'families/{familyId}/invoices/{invoiceId}/events/{eventId}', retry: true },
  async (e) => {
    // the app and e2e suites run against the emulator and must never reach FCM
    const send: SendPush = process.env.FUNCTIONS_EMULATOR === 'true'
      ? async () => 'sent'
      : fcmSender(getMessaging());
    await notifyInvoiceSentCore(getFirestore(), send, {
      familyId: e.params.familyId,
      invoiceId: e.params.invoiceId,
      eventId: e.params.eventId,
      to: String(e.data?.get('to') ?? ''),
      at: new Date(e.time),
    }, () => new Date());
  });

// retry: same as onInvoiceEvent; a phone that could not be told is tried again
export const onActivityRequest = onDocumentCreated(
  { document: 'families/{familyId}/activityRequests/{requestId}', retry: true },
  async (e) => {
    const send: SendPush = process.env.FUNCTIONS_EMULATOR === 'true'
      ? async () => 'sent'
      : fcmSender(getMessaging());
    await notifyActivityRequestCore(getFirestore(), send, {
      familyId: e.params.familyId, requestId: e.params.requestId,
    }, () => new Date());
  });
