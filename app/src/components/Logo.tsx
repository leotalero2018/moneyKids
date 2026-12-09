/** The Money Kids piggy mark, optionally with the wordmark beside it. */
export function Logo({ variant }: { variant: 'full' | 'mark' }) {
  const full = variant === 'full';
  return (
    <svg
      role="img"
      aria-label="Money Kids"
      width={full ? 150 : 40}
      height={full ? 40 : 40}
      viewBox={full ? '0 0 150 40' : '0 0 40 40'}
    >
      <rect width="40" height="40" rx="9" fill="var(--c-accent)" />
      <circle cx="19" cy="9" r="3" fill="var(--c-coin)" />
      <rect x="11" y="27" width="4" height="6" rx="2" fill="var(--c-pink-deep)" />
      <rect x="23" y="27" width="4" height="6" rx="2" fill="var(--c-pink-deep)" />
      <ellipse cx="19" cy="22" rx="12" ry="9.5" fill="var(--c-pink)" />
      <path d="M22 14c1-3 3-4 5-3.5.3 2.2-.7 4-2.7 4.7z" fill="var(--c-pink)" stroke="var(--c-pink-deep)" strokeWidth="0.7" strokeLinejoin="round" />
      <ellipse cx="30" cy="23" rx="3.6" ry="3" fill="var(--c-pink-soft)" />
      <circle cx="26" cy="20" r="1.2" fill="var(--c-ink)" />
      <rect x="15.5" y="13.5" width="7" height="1.3" rx="0.65" fill="var(--c-pink-deep)" />
      {full && (
        <text x="48" y="28" fontFamily="var(--f-stack)" fontWeight="800" fontSize="22" fill="var(--c-accent)">
          MoneyKids
        </text>
      )}
    </svg>
  );
}
