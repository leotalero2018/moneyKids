import styles from './Pig.module.css';
import { READ_FIRST_OFF } from '../voice/ReadFirst.js';

export type PigMood = 'idle' | 'talking' | 'cheering' | 'thinking' | 'sad';

const EAR = 'M276 172 C282 134 312 122 334 130 C340 160 326 186 300 194 Z';
const EAR_DROOP = 'M276 176 C270 150 300 140 330 160 C340 190 326 214 304 218 Z';

function Eye({ mood }: { mood: PigMood }) {
  if (mood === 'cheering') {
    // closed happy eye: an upward arc
    return <path d="M314 254 Q330 232 346 254" fill="none" stroke="var(--c-ink)" strokeWidth="9" strokeLinecap="round" />;
  }
  const dy = mood === 'thinking' ? -8 : 0;
  const dx = mood === 'thinking' ? -3 : 0;
  return (
    <g>
      <circle cx={330 + dx} cy={248 + dy} r="14" fill="var(--c-ink)" />
      <circle cx={335 + dx} cy={243 + dy} r="5" fill="var(--c-surface)" />
      {mood === 'sad' && (
        <path d="M326 262 C308 288 344 288 326 262 Z" fill="var(--c-learn)" />
      )}
    </g>
  );
}

function Mouth({ mood }: { mood: PigMood }) {
  switch (mood) {
    case 'talking':
      return (
        <g>
          <ellipse cx="354" cy="320" rx="26" ry="22" fill="var(--c-pink-deep)" />
          <ellipse cx="354" cy="330" rx="13" ry="8" fill="var(--c-pink)" />
        </g>
      );
    case 'cheering':
      return <path d="M326 312 Q352 346 380 312 Z" fill="var(--c-pink-deep)" stroke="var(--c-pink-deep)" strokeWidth="6" strokeLinejoin="round" />;
    case 'sad':
      return <path d="M330 328 Q350 312 372 328" fill="none" stroke="var(--c-pink-deep)" strokeWidth="7" strokeLinecap="round" />;
    case 'thinking':
      return <path d="M334 322 L362 322" fill="none" stroke="var(--c-pink-deep)" strokeWidth="7" strokeLinecap="round" />;
    default:
      return <path d="M330 318 Q350 332 372 318" fill="none" stroke="var(--c-pink-deep)" strokeWidth="7" strokeLinecap="round" />;
  }
}

function PigSvg({ mood, size, label }: { mood: PigMood; size: number; label?: string }) {
  const decorative = label === undefined;
  return (
    <svg
      className={styles.pig}
      data-mood={decorative ? undefined : mood}
      width={size}
      height={size}
      viewBox="30 30 420 400"
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      <g className={styles.body}>
        {/* coin dropping into the slot */}
        <g className={styles.coin}>
          <circle cx="246" cy="108" r="34" fill="var(--c-coin)" />
          <circle cx="246" cy="108" r="22" fill="none" stroke="var(--c-coin-rim)" strokeWidth="6" />
        </g>
        {/* legs and tail */}
        <rect x="150" y="336" width="48" height="62" rx="22" fill="var(--c-pink-deep)" />
        <rect x="290" y="336" width="48" height="62" rx="22" fill="var(--c-pink-deep)" />
        <path d="M104 268 C70 262 64 224 92 218 C112 214 112 236 96 238" fill="none" stroke="var(--c-pink-deep)" strokeWidth="14" strokeLinecap="round" />
        {/* body */}
        <ellipse cx="238" cy="276" rx="152" ry="122" fill="var(--c-pink)" />
        <ellipse cx="224" cy="236" rx="96" ry="52" fill="var(--c-pink-soft)" opacity="0.55" />
        {mood === 'cheering' && (
          <g stroke="var(--c-pink-deep)" strokeWidth="24" strokeLinecap="round">
            <line className={styles.armL} x1="146" y1="204" x2="96" y2="124" />
            <line className={styles.armR} x1="194" y1="176" x2="176" y2="92" />
          </g>
        )}
        {/* ear */}
        <path d={mood === 'sad' ? EAR_DROOP : EAR} fill="var(--c-pink)" stroke="var(--c-pink-deep)" strokeWidth="8" strokeLinejoin="round" />
        {/* snout */}
        <ellipse cx="380" cy="286" rx="46" ry="38" fill="var(--c-pink-soft)" />
        <ellipse cx="368" cy="286" rx="8" ry="12" fill="var(--c-pink-deep)" />
        <ellipse cx="394" cy="286" rx="8" ry="12" fill="var(--c-pink-deep)" />
        <Eye mood={mood} />
        {/* cheek */}
        <ellipse cx="322" cy="296" rx="18" ry="11" fill="var(--c-pink-deep)" opacity="0.4" />
        <Mouth mood={mood} />
        {/* coin slot */}
        <rect x="204" y="170" width="84" height="16" rx="8" fill="var(--c-pink-deep)" />
      </g>
      {mood === 'thinking' && (
        <g fill="var(--c-ink-soft)">
          <circle className={styles.dot1} cx="380" cy="178" r="5" />
          <circle className={styles.dot2} cx="402" cy="156" r="8" />
          <circle className={styles.dot3} cx="428" cy="128" r="12" />
        </g>
      )}
      {mood === 'cheering' && (
        <g fill="var(--c-coin)">
          <path className={styles.spark1} d="M96 120 l6 16 16 6 -16 6 -6 16 -6 -16 -16 -6 16 -6z" />
          <path className={styles.spark2} d="M420 90 l5 12 12 5 -12 5 -5 12 -5 -12 -12 -5 12 -5z" />
        </g>
      )}
    </svg>
  );
}

/** The Money Kids pig mascot. A button when `onTap` is given, otherwise a picture. */
export function Pig({
  mood = 'idle',
  size = 64,
  onTap,
  label,
}: {
  mood?: PigMood;
  size?: number;
  onTap?: () => void;
  label: string;
}) {
  if (onTap) {
    return (
      <button type="button" className={styles.button} data-mood={mood} aria-label={label} onClick={onTap} {...READ_FIRST_OFF}>
        <PigSvg mood={mood} size={size} />
      </button>
    );
  }
  return <PigSvg mood={mood} size={size} label={label} />;
}
