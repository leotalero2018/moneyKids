import { useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import { trackAction } from '../lib/actionLoader.js';
import styles from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'danger';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  variant?: Variant;
  /** Show the spinner and block taps, for work this button did not start itself. */
  loading?: boolean;
  /** Return a promise and the button shows a spinner (and the app-wide loader) until it settles. */
  onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown;
};

export function Button({ variant = 'primary', loading = false, onClick, disabled, children, ...rest }: Props) {
  const [running, setRunning] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    const result = onClick?.(e);
    if (result instanceof Promise) {
      setRunning(true);
      void trackAction(result).catch(() => {}).finally(() => { if (mounted.current) setRunning(false); });
    }
  }

  const busy = loading || running;
  return (
    <button
      className={`${styles.button} ${styles[variant]}${busy ? ` ${styles.busy}` : ''}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={handleClick}
      {...rest}
    >
      {busy && <span className={styles.spinner} aria-hidden="true" />}
      {children}
    </button>
  );
}
