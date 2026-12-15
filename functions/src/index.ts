import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { createJoinCodeCore, mintKidTokenCore, revokeKidAccessCore } from './joinCodes.js';
import { approveInvoiceCore } from './approval.js';
import { acceptCounterOfferCore } from './counterOffer.js';
import { recordPayoutCore } from './payout.js';
import { setDeductionRulesCore } from './deductionRules.js';
import { createParentInviteCore, acceptParentInviteCore } from './parentInvites.js';
import { startHelperSessionCore } from './helperSession.js';
import { flagFromTurnCore } from './helperFlag.js';
import { mintClientSecret } from './openaiRealtime.js';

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
