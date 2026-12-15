import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getDownloadURL, ref } from 'firebase/storage';
import { useFirebase } from '../firebase/FirebaseContext.js';
import { READ_FIRST_OFF } from '../voice/ReadFirst.js';
import styles from './VoiceRecorder.module.css';

const heardKey = (k: string) => `mk.heard.${k}`;
function wasHeard(k: string): boolean {
  try { return localStorage.getItem(heardKey(k)) !== null; } catch { return false; }
}
function markHeard(k: string): void {
  try { localStorage.setItem(heardKey(k), '1'); } catch { /* private mode */ }
}

/** A big ▶. With `autoPlayKey` it plays itself once per device, then stays quiet. */
export function VoiceNotePlayer({ path, autoPlayKey }: { path: string; autoPlayKey?: string }) {
  const { t } = useTranslation();
  const fb = useFirebase();
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    // a new path means a new recording: drop the element built for the old url
    try { audio.current?.pause(); } catch { /* ignore */ }
    audio.current = null;
    setPlaying(false);
    getDownloadURL(ref(fb.storage, path)).then((u) => { if (live) setUrl(u); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [fb.storage, path]);

  function play(): void {
    if (!url) return;
    const a = (audio.current ??= new Audio(url));
    a.onended = () => setPlaying(false);
    setPlaying(true);
    try {
      // heard only once the browser actually started it: autoplay can be refused
      void Promise.resolve(a.play()).then(
        () => { if (autoPlayKey) markHeard(autoPlayKey); },
        () => setPlaying(false),
      );
    } catch { setPlaying(false); }
  }

  // refs, not deps: the effect must fire once when the url arrives
  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => {
    if (url && autoPlayKey && !wasHeard(autoPlayKey)) playRef.current();
  }, [url, autoPlayKey]);

  useEffect(() => () => { try { audio.current?.pause(); } catch { /* ignore */ } }, []);

  function toggle() {
    if (playing) {
      try { audio.current?.pause(); } catch { /* ignore */ }
      setPlaying(false);
    } else {
      play();
    }
  }

  return (
    <button
      type="button" className={styles.big} aria-label={t('voice.play')}
      disabled={!url} onClick={toggle}
      // play/pause is a toggle, not a choice: reading it would talk over the note
      {...READ_FIRST_OFF}
      data-failed={failed ? 'true' : undefined}
    >{failed ? '⚠️' : playing ? '⏸' : '▶'}</button>
  );
}
