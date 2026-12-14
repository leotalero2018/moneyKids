/** The gold coin from the pig's slot, drawn the same way everywhere (not a grey system emoji). */
export function Coin({ size = '1em' }: { size?: string }) {
  return (
    <svg viewBox="0 0 68 68" width={size} height={size} aria-hidden="true" focusable="false" style={{ display: 'block' }}>
      <circle cx="34" cy="36" r="32" fill="var(--c-coin-rim)" />
      <circle cx="34" cy="32" r="32" fill="var(--c-coin)" />
      <circle cx="34" cy="32" r="21" fill="none" stroke="var(--c-coin-rim)" strokeWidth="5" />
      <path d="M26 20 Q34 14 42 20" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
