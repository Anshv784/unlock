/** Two bars: the share, and the token below it with the gap marked above. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="18" y="4" width="10" height="24" rx="2.5" fill="currentColor" opacity="0.35" />
      <rect x="4" y="15" width="10" height="13" rx="2.5" fill="currentColor" />
      <rect x="4.75" y="4.75" width="8.5" height="8" rx="1.8" fill="none" stroke="#ff5b36" strokeWidth="1.5" strokeDasharray="2.2 1.6" />
    </svg>
  );
}
export function Wordmark() {
  return (
    <span className="wordmark">
      <Mark />
      <span>Unlock</span>
    </span>
  );
}
