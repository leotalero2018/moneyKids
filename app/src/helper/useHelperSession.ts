import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HELPER_MAX_TURNS, HELPER_SESSION_SECONDS, HELPER_SILENCE_SECONDS,
} from '@money-kids/shared';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { callables } from '../lib/callables.js';
import { appendTurn } from '../lib/helperSessions.js';
import { useVoice } from '../voice/VoiceContext.js';
import { isActivityEvent, turnFromEvent } from './helperEvents.js';
import { connectHelper, type HelperConnection } from './realtimeClient.js';

export type HelperState = 'idle' | 'starting' | 'live' | 'ended' | 'error';
export type HelperError = 'daily-limit' | 'helper-off' | 'mic-denied' | 'unavailable';
export interface ShownTurn { who: 'kid' | 'helper' | 'flag'; text: string }

export interface HelperSessionApi {
  state: HelperState;
  turns: ShownTurn[];
  error: HelperError | null;
  start(): void;
  end(): void;
}

function errorFrom(err: unknown): HelperError {
  const e = err as { name?: unknown; message?: unknown } | null;
  if (e?.name === 'NotAllowedError') return 'mic-denied';
  if (e?.message === 'daily-limit' || e?.message === 'helper-off') return e.message;
  return 'unavailable';
}

export function useHelperSession(
  { familyId, activityId }: { familyId: string; activityId: string },
): HelperSessionApi {
  const fb = useFirebase();
  const voice = useVoice();
  const { t, i18n } = useTranslation();
  const [state, setStateRaw] = useState<HelperState>('idle');
  const [turns, setTurns] = useState<ShownTurn[]>([]);
  const [error, setError] = useState<HelperError | null>(null);

  // refs carry the truth for async callbacks; state is only for rendering
  const phase = useRef<HelperState>('idle');
  const attempt = useRef(0); // bumped by end/unmount: a pending start that sees a newer value must give up
  const conn = useRef<HelperConnection | null>(null);
  const index = useRef(0);
  const sessionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const setState = useCallback((s: HelperState) => {
    phase.current = s;
    if (mounted.current) setStateRaw(s);
  }, []);

  const clearTimers = () => {
    if (sessionTimer.current) clearTimeout(sessionTimer.current);
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    sessionTimer.current = silenceTimer.current = null;
  };

  const finish = useCallback((next: 'ended' | 'error' = 'ended') => {
    attempt.current++;
    clearTimers();
    const c = conn.current;
    conn.current = null;
    c?.close(); // onClose re-enters finish; phase check below makes that a no-op
    if (phase.current !== 'ended' && phase.current !== 'error') setState(next);
  }, [setState]);

  const armSilence = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = setTimeout(() => finish('ended'), HELPER_SILENCE_SECONDS * 1000);
  }, [finish]);

  const start = useCallback(() => {
    if (phase.current === 'starting' || phase.current === 'live') return;
    const mine = ++attempt.current;
    const stale = () => attempt.current !== mine;
    index.current = 0;
    setTurns([]);
    setError(null);
    setState('starting');
    void (async () => {
      try {
        const { data } = await callables(fb).startHelperSession({
          familyId, activityId, lang: i18n.language.startsWith('en') ? 'en' : 'es',
        });
        if (stale()) return;
        const sessionId = data.sessionId;
        // events can arrive before connectHelper resolves: acks wait for the connection
        let connection: HelperConnection | null = null;
        const pendingAcks: string[] = [];
        const write = (i: number, who: ShownTurn['who'], text: string) => {
          const attempt = (retry: boolean): Promise<void> => appendTurn(fb, familyId, sessionId, i, who, text)
            .catch((err: unknown) => {
              // never log the transcript text
              console.warn('helper turn write failed', { index: i, who, code: (err as { code?: unknown })?.code });
              // the flag turn is the only path to the parent's warning: try once more
              return who === 'flag' && retry ? attempt(false) : undefined;
            });
          void attempt(true);
        };
        connection = await connectHelper({
          clientSecret: data.clientSecret,
          onEvent(e) {
            if (stale()) return;
            const turn = turnFromEvent(e);
            if (!turn && !isActivityEvent(e)) return;
            armSilence();
            if (!turn) return;
            if (turn.who === 'flag' && turn.callId) {
              if (connection) connection.acknowledgeTool(turn.callId);
              else pendingAcks.push(turn.callId);
            }
            if (index.current >= HELPER_MAX_TURNS) return;
            const i = index.current++;
            setTurns((prev) => [...prev, { who: turn.who, text: turn.text }]);
            write(i, turn.who, turn.text);
          },
          onClose() { if (!stale()) finish('ended'); },
        });
        if (stale()) { connection.close(); return; } // the microphone must never stay on
        conn.current = connection;
        pendingAcks.splice(0).forEach((id) => connection?.acknowledgeTool(id));
        setState('live');
        sessionTimer.current = setTimeout(() => finish('ended'), HELPER_SESSION_SECONDS * 1000);
        armSilence();
      } catch (err) {
        if (stale()) return;
        attempt.current++;
        setError(errorFrom(err));
        setState('error');
      }
    })();
  }, [fb, familyId, activityId, i18n.language, armSilence, finish, setState]);

  const end = useCallback(() => finish('ended'), [finish]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      attempt.current++; // a connect still pending closes itself when it resolves
      clearTimers();
      const c = conn.current;
      conn.current = null;
      phase.current = 'idle'; // StrictMode remount may start again
      c?.close();
    };
  }, []);

  // the pig's clips stay quiet while the helper owns the speaker
  const live = state === 'starting' || state === 'live';
  const { setHelperLive, stopSpeaking } = voice;
  useEffect(() => {
    setHelperLive(live);
    if (live) stopSpeaking();
    return () => setHelperLive(false);
  }, [live, setHelperLive, stopSpeaking]);

  const { speak } = voice;
  useEffect(() => {
    if (state === 'ended') speak(t('helper.closing'));
  }, [state, speak, t]);

  return { state, turns, error, start, end };
}
