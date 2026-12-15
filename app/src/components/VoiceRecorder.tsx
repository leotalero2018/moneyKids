import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVoice } from '../voice/VoiceContext.js';
import { MAX_VOICE_SECONDS, pickRecordingMimeType } from '../lib/voiceNotes.js';
import { READ_FIRST_OFF } from '../voice/ReadFirst.js';
import styles from './VoiceRecorder.module.css';

type Phase = 'idle' | 'recording' | 'preview' | 'unavailable';

function recordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined'
    && typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function';
}

/**
 * Record, hear it back, then keep (✓) or redo (↺). Pictures only: the
 * youngest users cannot read. Never throws into the page: a missing or denied
 * microphone becomes a crossed-out mic and the photo path still works.
 */
export function VoiceRecorder({ onRecorded, disabled, speakUnavailable = false, silent = false }: {
  onRecorded(blob: Blob): void; disabled?: boolean;
  /** speak mic_unavailable unprompted (5-8 only); a denial after a tap always speaks */
  speakUnavailable?: boolean;
  /** never speak (parent screens): the crossed-out mic is the whole message */
  silent?: boolean;
}) {
  const { t } = useTranslation();
  const { say } = useVoice();
  const [phase, setPhase] = useState<Phase>(() => (recordingSupported() ? 'idle' : 'unavailable'));
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunks = useRef<Blob[]>([]);
  const blob = useRef<Blob | null>(null);
  const url = useRef<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const alive = useRef(true);
  const warned = useRef(false);
  const tapped = useRef(false);
  // set synchronously, before the getUserMedia await: a second tap in that
  // gap would otherwise open a second stream whose tracks nothing stops
  const starting = useRef(false);
  const [startingUi, setStartingUi] = useState(false);

  const releaseMic = useCallback(() => {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    stream.current?.getTracks().forEach((track) => { try { track.stop(); } catch { /* gone */ } });
    stream.current = null;
  }, []);

  const dropPreview = useCallback(() => {
    try { player.current?.pause(); } catch { /* ignore */ }
    player.current = null;
    if (url.current) { try { URL.revokeObjectURL(url.current); } catch { /* ignore */ } }
    url.current = null;
    blob.current = null;
    setPlaying(false);
  }, []);

  // say it once, whichever way the mic turned out to be unavailable
  useEffect(() => {
    if (!silent && phase === 'unavailable' && !warned.current && (tapped.current || speakUnavailable)) {
      warned.current = true;
      void say('mic_unavailable');
    }
  }, [phase, say, speakUnavailable, silent]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const r = recorder.current;
      recorder.current = null;
      if (r && r.state !== 'inactive') { try { r.stop(); } catch { /* ignore */ } }
      releaseMic();
      dropPreview();
    };
  }, [releaseMic, dropPreview]);

  function stop() {
    const r = recorder.current;
    if (r && r.state !== 'inactive') { try { r.stop(); } catch { /* ignore */ } }
  }

  async function start() {
    if (phase !== 'idle' || starting.current) return;
    starting.current = true;
    setStartingUi(true);
    tapped.current = true;
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      starting.current = false;
      if (alive.current) { setStartingUi(false); setPhase('unavailable'); }
      return;
    }
    starting.current = false;
    if (!alive.current) { media.getTracks().forEach((track) => track.stop()); return; }
    setStartingUi(false);
    stream.current = media;
    try {
      const mime = typeof MediaRecorder.isTypeSupported === 'function'
        ? pickRecordingMimeType((m) => MediaRecorder.isTypeSupported(m)) : null;
      const rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e: BlobEvent) => { if (e.data && e.data.size > 0) chunks.current.push(e.data); };
      rec.onstop = () => {
        releaseMic();
        recorder.current = null;
        if (!alive.current) return;
        const type = (rec.mimeType || mime || 'audio/webm');
        const out = new Blob(chunks.current, { type: type.startsWith('audio/') ? type : 'audio/webm' });
        blob.current = out;
        try { url.current = URL.createObjectURL(out); } catch { url.current = null; }
        setPhase('preview');
      };
      recorder.current = rec;
      rec.start();
    } catch {
      releaseMic();
      if (alive.current) setPhase('unavailable');
      return;
    }
    setSeconds(0);
    setPhase('recording');
    let elapsed = 0;
    timer.current = setInterval(() => {
      elapsed += 1;
      setSeconds(elapsed);
      if (elapsed >= MAX_VOICE_SECONDS) stop();
    }, 1000);
  }

  function togglePlay() {
    if (!url.current) return;
    if (playing) {
      try { player.current?.pause(); } catch { /* ignore */ }
      setPlaying(false);
      return;
    }
    const a = (player.current ??= new Audio(url.current));
    a.onended = () => setPlaying(false);
    setPlaying(true);
    try {
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(() => setPlaying(false));
    } catch { setPlaying(false); }
  }

  function redo() {
    dropPreview();
    setSeconds(0);
    setPhase('idle');
  }

  function keep() {
    const out = blob.current;
    if (out) onRecorded(out);
    redo();
  }

  if (phase === 'unavailable') {
    return (
      <div className={styles.wrap} {...READ_FIRST_OFF}>
        <button
          type="button" disabled className={`${styles.big} ${styles.crossed}`}
          aria-label={t('voice.micUnavailable')}
        >🎤</button>
      </div>
    );
  }

  if (phase === 'preview') {
    return (
      <div className={styles.wrap} {...READ_FIRST_OFF}>
        <button type="button" className={styles.big} aria-label={t('voice.play')} onClick={togglePlay}>
          {playing ? '⏸' : '▶'}
        </button>
        <div className={styles.row}>
          <button type="button" className={styles.pic} aria-label={t('voice.redo')} onClick={redo}>↺</button>
          <button
            type="button" className={styles.pic} aria-label={t('voice.useIt')}
            disabled={disabled} onClick={keep}
          >✓</button>
        </div>
      </div>
    );
  }

  const recording = phase === 'recording';
  return (
    <div className={styles.wrap} {...READ_FIRST_OFF}>
      <button
        type="button"
        className={`${styles.big} ${recording ? styles.recording : ''}`}
        aria-label={recording ? t('voice.stop') : t('voice.record')}
        disabled={disabled || startingUi}
        onClick={recording ? stop : () => void start()}
      >
        <span className={recording ? styles.dot : undefined}>{recording ? '⏹' : '🎤'}</span>
      </button>
      {recording && (
        <span className={styles.counter} role="timer" aria-live="off">
          {t('voice.seconds', { n: seconds })}
        </span>
      )}
    </div>
  );
}
