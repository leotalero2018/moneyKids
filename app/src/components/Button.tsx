import { useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import { MAX_ACTION_MS, trackAction } from '../lib/actionLoader.js';
import styles from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'danger';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: Variant;
  /** Return a promise and the button shows a spinner (and the app-wide loader) until it settles. */
  onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown;
};

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as { then?: unknown } | null)?.then === 'function';
}

export function Button({ variant = 'primary', onClick, disabled, className, children, ...rest }: Props) {
  const [running, setRunning] = useState(false);
  const mounted = useRef(true);
  // a late settle from an earlier, timed-out tap must not end a newer one
  const run = useRef(0);
  useEffect(() => {
    mounted.current = true; // StrictMode unmounts and remounts once in dev
    return () => { mounted.current = false; };
  }, []);

  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    const result = onClick?.(e);
    if (!isThenable(result)) return;
    setRunning(true);
    const id = ++run.current;
    // never latch: a direct Firestore write settles only on server ack, which
    // offline may be minutes away. Screens that move money keep their own
    // `busy` flag on until settle, so this timeout never re-enables those.
    const release = () => { if (mounted.current && run.current === id) setRunning(false); };
    const timer = setTimeout(release, MAX_ACTION_MS);
    void trackAction(Promise.resolve(result)).catch(() => {}).finally(() => {
      clearTimeout(timer);
      release();
    });
  }

  const classes = [styles.button, styles[variant], running && styles.busy, className].filter(Boolean).join(' ');
  return (
    <button
      {...rest}
      className={classes}
      disabled={disabled || running}
      aria-busy={running || undefined}
      onClick={handleClick}
    >
      {running && <span className={styles.spinner} aria-hidden="true" />}
      {children}
    </button>
  );
}
