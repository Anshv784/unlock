export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9a6b" />
          <stop offset=".55" stopColor="#b48cff" />
          <stop offset="1" stopColor="#6cf0c2" />
        </linearGradient>
      </defs>
      <path d="M22 28v-6a10 10 0 0 1 19.6-2.8" fill="none" stroke="url(#lg)" strokeWidth="5" strokeLinecap="round" />
      <rect x="15" y="28" width="34" height="24" rx="7" fill="url(#lg)" />
      <circle cx="32" cy="39" r="3.5" fill="#0b0e1d" />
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
