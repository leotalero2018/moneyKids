import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { avatarEmoji, isSpecialAvatar, milestoneAvatar, STEPS_PER_MILESTONE } from '../lib/avatars.js';
import { FORK_SPAN, stopPosition, trailHeight, TRAIL_WIDTH, type Stop } from './trail.js';
import styles from './map.module.css';

/** The level a milestone stop stands for: the 5th stop is level 2. */
export const levelAt = (stop: number) => stop / STEPS_PER_MILESTONE + 1;

/**
 * The winding path. `at` is how many steps to draw as done right now: while
 * the avatar is hopping it is behind the kid's real steps. `children` is drawn
 * in the gap the trail leaves above stop `forkAfter`.
 */
export function TrailView({ stops, at, avatar, teen, reducedMotion, forkAfter, children }: {
  stops: Stop[]; at: number; avatar: string | null | undefined; teen: boolean; reducedMotion: boolean;
  forkAfter: number; children?: ReactNode;
}) {
  const { t } = useTranslation();
  const here = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  const total = stops.length;
  const place = (n: number) => {
    const { x, y } = stopPosition(n, total, forkAfter);
    return { left: `${(x / TRAIL_WIDTH) * 100}%`, top: y };
  };

  // keep the kid's place in view, low on the screen so the fork above it shows:
  // at once when the map opens, gently after
  useEffect(() => {
    const behavior = first.current || reducedMotion ? 'auto' : 'smooth';
    first.current = false;
    here.current?.scrollIntoView?.({ block: 'end', behavior });
  }, [at, total, forkAfter, reducedMotion]);

  // the window was scrolled to the avatar: the next screen starts at its top
  useEffect(() => () => window.scrollTo(0, 0), []);

  // the avatar covers the stop it stands on, so it carries that stop's sign
  const under = stops[at];
  const sign = [
    under?.kind === 'waiting' && '⏳',
    under?.milestone && !teen && '🎁',
  ].filter(Boolean).join('');

  const points = stops.map((s) => stopPosition(s.n, total, forkAfter));
  // each piece leaves and arrives going straight up, which makes the path wind;
  // the fork's own lines cross the gap
  const path = points.reduce((d, p, i) => {
    if (i === 0 || i === forkAfter) return `${d}M${p.x} ${p.y}`;
    const q = points[i - 1]!;
    const mid = (p.y + q.y) / 2;
    return `${d} C${q.x} ${mid} ${p.x} ${mid} ${p.x} ${p.y}`;
  }, '');

  return (
    <div className={teen ? `${styles.trail} ${styles.teen}` : styles.trail} style={{ height: trailHeight(total, forkAfter) }}>
      <svg className={styles.path} viewBox={`0 0 ${TRAIL_WIDTH} ${trailHeight(total, forkAfter)}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={path} />
      </svg>
      <div className={styles.fork} style={{ top: stopPosition(forkAfter + 1, total, forkAfter).y, height: FORK_SPAN }}>
        {children}
      </div>
      <ol className={styles.stops}>
        {stops.map((s) => {
          const kind = s.kind === 'done' && s.n > at ? 'next' : s.kind;
          const done = kind === 'done';
          const current = s.n === at + 1;
          const level = teen && s.milestone ? t('map.level', { level: levelAt(s.n) }) : null;
          // an opened chest shows who was inside
          const chest = s.milestone && !teen
            ? (done && avatarEmoji(milestoneAvatar(s.n / STEPS_PER_MILESTONE))) || '🎁'
            : null;
          const icon = chest ?? (done ? '✓' : '?');
          return (
            <li
              key={s.n} style={place(s.n)} data-stop={s.n} data-kind={kind}
              data-pillar={done && s.pillar ? s.pillar : undefined}
              data-milestone={s.milestone || undefined}
              aria-current={current ? 'step' : undefined}
              className={[
                styles.stop, styles[kind], done && s.pillar && styles[`pillar_${s.pillar}`],
                s.milestone && styles.milestone, current && styles.current,
              ].filter(Boolean).join(' ')}
            >
              {!current && <span aria-hidden="true" className={styles.icon}>{icon}</span>}
              {level && <span className={styles.level}>{level}</span>}
              <span className="visually-hidden">
                {t(done ? 'map.stepDone' : 'map.step', { n: s.n })}
                {kind === 'waiting' && `. ${t('map.waiting')}`}
              </span>
            </li>
          );
        })}
      </ol>
      <span
        ref={here} data-testid="map-avatar" data-at={at + 1} aria-hidden="true" style={place(at + 1)}
        className={isSpecialAvatar(avatar) ? `${styles.avatar} avatar-earned` : styles.avatar}
      >
        {/* a new key restarts the jump on every hop */}
        <span key={at} className={styles.jump}>{avatarEmoji(avatar) ?? '✨'}</span>
        {sign && <span className={styles.sign}>{sign}</span>}
      </span>
    </div>
  );
}
