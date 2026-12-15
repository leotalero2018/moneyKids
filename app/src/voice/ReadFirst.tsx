import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useVoice } from './VoiceContext.js';

/** Spread on an element (or a wrapper) whose controls must act on the first tap. */
export const READ_FIRST_OFF = { 'data-read-first': 'off' } as const;

const CONTROL = 'button, a, [role="button"]';

/** What a voice should say for a control: data-speak, else its accessible name. */
export function spokenText(el: Element): string {
  const own = el.getAttribute('data-speak') ?? el.getAttribute('aria-label');
  if (own !== null && own.trim() !== '') return own.trim();
  // visible words only: emoji and badges marked aria-hidden are decoration
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * For kids who can't read yet: inside the zone, the first tap on any option
 * reads it aloud and rings it (data-armed); a second tap on the same option
 * chooses it. Done once, by catching clicks before they reach the option, so
 * every option on every screen (and any added later) behaves the same.
 * Without a usable voice (muted, no speech, no voice for the language) it
 * steps aside and one tap chooses, as everywhere else.
 */
export function ReadFirstZone({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const { speak, canSpeak, stopSpeaking } = useVoice();
  const armed = useRef<Element | null>(null);
  const { pathname, search } = useLocation();

  const disarm = () => {
    armed.current?.removeAttribute('data-armed');
    armed.current = null;
  };

  // a new screen starts with nothing rung
  useEffect(() => disarm, [pathname, search]);

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    if (!enabled || !canSpeak) { disarm(); return; }
    // keyboard, screen readers and el.click() report no taps (detail 0): they
    // already know what they activate, so the click goes straight through
    if (e.detail === 0) return;
    const target = e.target as Element | null;
    const control = target?.closest?.(CONTROL);
    if (!control || !e.currentTarget.contains(control)) return;
    if (control.closest('[data-read-first="off"]')) return;
    if ((control as HTMLButtonElement).disabled || control.getAttribute('aria-disabled') === 'true') return;
    const text = spokenText(control);
    if (text === '') return;

    if (armed.current === control && control.isConnected) {
      disarm(); // second tap: let it through, and stop reading over what comes next
      stopSpeaking();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    disarm();
    armed.current = control;
    control.setAttribute('data-armed', 'true');
    speak(text);
  }

  return <div style={{ display: 'contents' }} onClickCapture={onClickCapture}>{children}</div>;
}
